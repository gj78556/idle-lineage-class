/* ============================================================================
 * js/offline.js — closed-browser offline gains for the current 8-slot build.
 *
 * This module is intentionally self-contained. It wraps the existing global
 * load/save/map/item/kill functions instead of rewriting game code, so future
 * upstream updates only need this script tag to be kept and the wrappers checked.
 * ========================================================================== */
(function () {
    'use strict';

    const CAP_HOURS = 24;
    const CAP_MS = CAP_HOURS * 60 * 60 * 1000;
    const HEARTBEAT_MS = 5000;
    const CKPT_MS = 5000;
    const OVERLAY_MIN_TICKS = 3000;
    const TS_PREFIX = 'afk_ts_';
    const MAP_PREFIX = 'afk_map_';
    const ROLE_PREFIX = 'afk_role_';
    const HIST_PREFIX = 'afk_hist_';
    const HIST_MAX = 5;

    let catchingUp = false;
    let killTally = null;
    let gainTally = null;
    let overlayEl = null;
    let overlayBar = null;
    let overlayText = null;

    function slotNo() { return Number(currentSlot) || 0; }
    function validSlot() { const n = slotNo(); return Number.isInteger(n) && n >= 1 && n <= 8; }
    function tsKey(slot) { return TS_PREFIX + (slot || currentSlot); }
    function mapKey(slot) { return MAP_PREFIX + (slot || currentSlot); }
    function roleKey(slot) { return ROLE_PREFIX + (slot || currentSlot); }
    function histKey(slot) { return HIST_PREFIX + (slot || currentSlot); }
    function nowMs() { return Date.now(); }
    function getLS(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
    function setLS(k, v) { try { localStorage.setItem(k, String(v)); } catch (e) {} }
    function removeLS(k) { try { localStorage.removeItem(k); } catch (e) {} }

    function roleFingerprint(p) {
        if (!p || !p.cls) return '';
        const owner = p.enSeed || ('legacy:' + (p.name || '') + '|' + p.cls);
        return String(owner) + '|' + String(p._roleEpoch || 'legacy');
    }

    function readSave(slot) {
        try {
            const raw = (typeof _lzGet === 'function') ? _lzGet('lineage_idle_save_' + slot) : getLS('lineage_idle_save_' + slot);
            if (!raw) return null;
            const unwrapped = (typeof _saveUnwrap === 'function') ? _saveUnwrap(raw) : { payload: raw };
            if (!unwrapped || !unwrapped.payload) return null;
            return JSON.parse(unwrapped.payload);
        } catch (e) {
            return null;
        }
    }

    function mapName(id) {
        if (!id) return '';
        try {
            if (typeof mapEntryOf === 'function') {
                const ent = mapEntryOf(id);
                if (ent && ent.t) return ent.t;
            }
            if (typeof MAP_CATEGORIES !== 'undefined') {
                for (const cat in MAP_CATEGORIES) {
                    const hit = (MAP_CATEGORIES[cat] || []).find(m => m && m.v === id);
                    if (hit) return hit.t || id;
                }
            }
            if (typeof DB !== 'undefined' && DB.towns && DB.towns[id]) return DB.towns[id].n || id;
            if (typeof DB !== 'undefined' && DB.maps && DB.maps[id]) return id;
        } catch (e) {}
        return id;
    }

    function fmtNum(n) {
        try { return Math.floor(n || 0).toLocaleString(); }
        catch (e) { return String(Math.floor(n || 0)); }
    }

    function fmtDuration(ms) {
        const sec = Math.max(0, Math.floor(ms / 1000));
        if (sec < 60) return sec + ' 秒';
        const min = Math.floor(sec / 60);
        if (min < 60) return min + ' 分钟';
        const h = Math.floor(min / 60);
        const rm = min % 60;
        return h + ' 小时' + (rm ? ' ' + rm + ' 分钟' : '');
    }

    function expTotal(lv, exp) {
        let total = Math.max(0, exp || 0);
        if (typeof getExpReq === 'function') {
            for (let i = 1; i < (lv || 1); i++) {
                const req = getExpReq(i);
                if (!Number.isFinite(req) || req <= 0) break;
                total += req;
            }
        }
        return total;
    }

    function snapshot() {
        const inv = {};
        try {
            (player.inv || []).forEach(it => {
                if (it && it.id) inv[it.id] = (inv[it.id] || 0) + (it.cnt || 1);
            });
        } catch (e) {}
        return {
            gold: player.gold || 0,
            lv: player.lv || 1,
            exp: player.exp || 0,
            inv
        };
    }

    function invDelta(before, after) {
        const ids = {};
        Object.keys(before.inv || {}).forEach(id => { ids[id] = true; });
        Object.keys(after.inv || {}).forEach(id => { ids[id] = true; });
        const out = [];
        Object.keys(ids).forEach(id => {
            const cnt = (after.inv[id] || 0) - (before.inv[id] || 0);
            if (cnt <= 0) return;
            const d = (typeof DB !== 'undefined' && DB.items) ? DB.items[id] : null;
            out.push({ id, n: d ? d.n : id, cnt, c: d ? (d.c || '') : '' });
        });
        out.sort((a, b) => b.cnt - a.cnt);
        return out;
    }

    function stampCore(ts) {
        try {
            if (!validSlot() || !player || !player.cls) return;
            const gs = document.getElementById('game-screen');
            if (!gs || gs.classList.contains('hidden')) return;
            setLS(tsKey(), ts || nowMs());
            if (typeof mapState !== 'undefined' && mapState && mapState.current) setLS(mapKey(), mapState.current);
            const fp = roleFingerprint(player);
            if (fp) setLS(roleKey(), fp);
        } catch (e) {}
    }

    function stamp() {
        if (catchingUp) return;
        stampCore(nowMs());
    }

    function readAnchor(slot) {
        const save = readSave(slot);
        const fp = roleFingerprint(save && save.p);
        const storedFp = getLS(roleKey(slot)) || '';
        const roleMatches = !storedFp || !fp || storedFp === fp;
        let map = roleMatches ? (getLS(mapKey(slot)) || '') : '';
        if (!map && save && save.ms) map = save.ms.current || '';
        const ts = roleMatches ? (+getLS(tsKey(slot)) || 0) : 0;
        return { map, ts, fp, roleMatches };
    }

    function raf() {
        return new Promise(resolve => {
            let done = false;
            const finish = () => { if (!done) { done = true; resolve(); } };
            try { requestAnimationFrame(finish); } catch (e) {}
            setTimeout(finish, 50);
        });
    }

    function sliceBudget(totalTicks) {
        if (totalTicks < 6000) return 35;
        if (totalTicks < 36000) return 70;
        return 120;
    }

    function showOverlay(totalTicks) {
        if (overlayEl) return;
        overlayEl = document.createElement('div');
        overlayEl.className = 'offline-catchup-overlay';
        overlayEl.innerHTML = [
            '<div class="offline-catchup-card">',
            '<div class="offline-catchup-title">离线挂机结算中</div>',
            '<div class="offline-catchup-sub">正在用真实战斗逻辑补算收益，请保持页面打开。</div>',
            '<div class="offline-catchup-track"><div class="offline-catchup-bar"></div></div>',
            '<div class="offline-catchup-text">0%</div>',
            '</div>'
        ].join('');
        document.body.appendChild(overlayEl);
        overlayBar = overlayEl.querySelector('.offline-catchup-bar');
        overlayText = overlayEl.querySelector('.offline-catchup-text');
        updateOverlay(0, 0, totalTicks);
    }

    function updateOverlay(frac, doneTicks, totalTicks) {
        if (!overlayBar || !overlayText) return;
        const pct = Math.max(0, Math.min(100, Math.floor(frac * 100)));
        overlayBar.style.width = pct + '%';
        overlayText.textContent = pct + '%　已结算 ' + fmtDuration(doneTicks * TICK_MS) + ' / 共 ' + fmtDuration(totalTicks * TICK_MS);
    }

    function removeOverlay() {
        if (overlayEl && overlayEl.parentNode) overlayEl.parentNode.removeChild(overlayEl);
        overlayEl = overlayBar = overlayText = null;
    }

    function gotoMap(id) {
        if (!id) return;
        try {
            if (typeof setMapSelectors === 'function') setMapSelectors(id);
            const sel = document.getElementById('map-select');
            if (sel) {
                if (![...sel.options].some(o => o.value === id)) {
                    const opt = document.createElement('option');
                    opt.value = id;
                    opt.textContent = mapName(id);
                    sel.appendChild(opt);
                }
                sel.value = id;
            }
            if (typeof changeMap === 'function') changeMap(true);
        } catch (e) {
            console.warn('[AFK] gotoMap failed:', id, e);
        }
    }

    function silentSave() {
        const prevFf = state.ff;
        try {
            state.ff = true;
            if (typeof saveGame === 'function') saveGame();
        } catch (e) {
            console.warn('[AFK] checkpoint save failed:', e);
        } finally {
            state.ff = prevFf;
        }
    }

    function buildHistory(closeTs, loginTs, settledTicks, before, after, huntMap, died, final) {
        const kills = [];
        Object.keys(killTally || {}).forEach(n => kills.push({ n, cnt: killTally[n] }));
        kills.sort((a, b) => b.cnt - a.cnt);
        const realMs = Math.max(0, (loginTs || nowMs()) - closeTs);
        const exp = Math.max(0, expTotal(after.lv, after.exp) - expTotal(before.lv, before.exp));
        return {
            v: 1,
            closeTs,
            loginTs: loginTs || nowMs(),
            realMs,
            settledMs: settledTicks * TICK_MS,
            capped: realMs > CAP_MS,
            status: final ? 'done' : 'checkpoint',
            kind: 'normal',
            map: mapName(huntMap),
            exp,
            gold: (after.gold || 0) - (before.gold || 0),
            lv: (after.lv || 0) - (before.lv || 0),
            items: invDelta(before, after),
            kills,
            died: !!died
        };
    }

    function recordHistory(rec) {
        if (!validSlot() || !rec || !rec.closeTs) return;
        try {
            let arr = [];
            try { arr = JSON.parse(getLS(histKey()) || '[]') || []; } catch (e) { arr = []; }
            if (!Array.isArray(arr)) arr = [];
            const idx = arr.findIndex(r => r && r.closeTs === rec.closeTs);
            if (idx >= 0) arr[idx] = rec;
            else arr.unshift(rec);
            if (arr.length > HIST_MAX) arr = arr.slice(0, HIST_MAX);
            setLS(histKey(), JSON.stringify(arr));
        } catch (e) {
            console.warn('[AFK] record history failed:', e);
        }
    }

    function summarize(before, after, doneTicks, died, huntMap) {
        const exp = Math.max(0, expTotal(after.lv, after.exp) - expTotal(before.lv, before.exp));
        const gold = (after.gold || 0) - (before.gold || 0);
        const lv = (after.lv || 0) - (before.lv || 0);
        const items = invDelta(before, after);
        const parts = [];
        if (gold > 0) parts.push('<span class="text-yellow-400 font-bold">' + fmtNum(gold) + ' 金币</span>');
        if (lv > 0) parts.push('<span class="text-green-400 font-bold">升 ' + lv + ' 级</span>');
        if (exp > 0) parts.push('<span class="text-purple-400 font-bold">' + fmtNum(exp) + ' 经验</span>');
        if (items.length) parts.push(items.slice(0, 12).map(it => it.n + '×' + fmtNum(it.cnt)).join('、'));
        const line = '<span class="text-sky-300 font-bold">离线挂机 ' + fmtDuration(doneTicks * TICK_MS) + '</span>'
            + '（在 <b>' + mapName(huntMap) + '</b>），获得：'
            + (parts.length ? parts.join('、') : '无明显收益') + '。';
        try { logSys(line); } catch (e) { console.log('[AFK]', line.replace(/<[^>]+>/g, '')); }
        if (died) {
            try { logSys('<span class="text-red-400 font-bold">离线期间角色阵亡，已结算到死亡前，并在村庄复活。</span>'); } catch (e) {}
        }
    }

    async function runCatchup(totalTicks, withOverlay, huntMap, timing) {
        if (catchingUp) return;
        catchingUp = true;
        killTally = {};
        gainTally = {};
        window.__afkKillTally = killTally;
        window.__afkGainTally = gainTally;

        let prevFf = false;
        let prevInTick = false;
        let done = 0;
        let died = false;
        let before = snapshot();
        let runError = null;
        const loginTs = timing && timing.loginTs ? timing.loginTs : nowMs();
        const closeTs = timing && timing.closeTs ? timing.closeTs : 0;

        try {
            if (typeof _gameLoopId !== 'undefined' && _gameLoopId !== null) { clearInterval(_gameLoopId); _gameLoopId = null; }
            if (typeof _saveLoopId !== 'undefined' && _saveLoopId !== null) { clearInterval(_saveLoopId); _saveLoopId = null; }

            prevFf = state.ff;
            prevInTick = state.inTick;
            state.ff = true;
            state.inTick = true;

            gotoMap(huntMap);
            before = snapshot();
            if (withOverlay) showOverlay(totalTicks);

            const budget = sliceBudget(totalTicks);
            let ckptAt = performance.now();
            while (done < totalTicks && state.running && !player.dead) {
                const started = performance.now();
                while (done < totalTicks && state.running && !player.dead && performance.now() - started < budget) {
                    tick();
                    settleDeadMobs();
                    done++;
                }
                if (withOverlay) updateOverlay(done / totalTicks, done, totalTicks);
                if (closeTs && done > 0 && !player.dead && performance.now() - ckptAt >= CKPT_MS) {
                    const mid = snapshot();
                    silentSave();
                    stampCore(closeTs + done * TICK_MS);
                    recordHistory(buildHistory(closeTs, loginTs, done, before, mid, huntMap, false, false));
                    ckptAt = performance.now();
                }
                await raf();
            }
            died = !!player.dead;
        } catch (e) {
            runError = e;
            console.error('[AFK] offline catchup stopped:', e);
        }

        const afterBattle = snapshot();
        try {
            if (died && typeof revive === 'function') {
                revive();
            } else if (!died && huntMap) {
                try { if (player.mhp) player.hp = player.mhp; if (player.mmp) player.mp = player.mmp; } catch (e) {}
                gotoMap(huntMap);
            } else if (typeof getHomeTown === 'function') {
                gotoMap(getHomeTown());
            }
        } catch (e) {
            console.warn('[AFK] landing failed:', e);
        }

        state.ff = prevFf;
        state.inTick = prevInTick;
        try { if (typeof startGameTimers === 'function') startGameTimers(); } catch (e) {}
        silentSave();
        if (closeTs && done > 0) recordHistory(buildHistory(closeTs, loginTs, done, before, afterBattle, huntMap, died, true));

        killTally = null;
        gainTally = null;
        window.__afkKillTally = null;
        window.__afkGainTally = null;
        removeOverlay();
        catchingUp = false;
        stamp();

        summarize(before, afterBattle, done, died, huntMap);
        if (runError) {
            try { logSys('<span class="text-red-400 font-bold">离线结算提前中止：' + String(runError.message || runError) + '</span>'); } catch (e) {}
        }
        try { if (typeof updateUI === 'function') updateUI(); } catch (e) {}
        try { if (typeof renderTabs === 'function') renderTabs(true); } catch (e) {}
    }

    function skipNote(msg) {
        try { if (typeof logSys === 'function') logSys('<span class="text-slate-400">' + msg + '</span>'); } catch (e) {}
    }

    function canOfflineMap(map) {
        if (!map) return { ok: false, reason: '上次关闭时没有有效地图，离线期间没有战斗收益。' };
        if (map.indexOf('town_') === 0) return { ok: false, reason: '上次关闭时人在安全区（' + mapName(map) + '），离线期间没有战斗收益。' };
        if (map === 'rift_battle') return { ok: false, reason: '上次在时空裂痕挑战中，排名/挑战地图不结算离线收益。' };
        if (map === 'oblivion_travel') return { ok: false, reason: '上次在特殊旅程地图中，当前稳定版暂不结算该地图离线收益。' };
        try {
            if (typeof isSiegeArea === 'function' && isSiegeArea(map)) return { ok: false, reason: '上次在攻城区，攻城地图不结算离线收益。' };
            if (typeof DB !== 'undefined' && DB.maps && !DB.maps[map] && !(typeof KING_ROOMS !== 'undefined' && KING_ROOMS[map])) {
                return { ok: false, reason: '上次所在地图暂不支持离线结算：' + mapName(map) + '。' };
            }
        } catch (e) {}
        return { ok: true };
    }

    function maybeCatchup(pre) {
        if (!pre || !validSlot() || !state || !state.running) return;
        if (!pre.ts) return;
        const map = pre.map || '';
        const eligibility = canOfflineMap(map);
        if (!eligibility.ok) {
            skipNote(eligibility.reason);
            return;
        }
        const gap = Math.max(0, nowMs() - pre.ts);
        const ms = Math.min(gap, CAP_MS);
        const ticks = Math.floor(ms / TICK_MS);
        if (ticks <= 0) return;
        runCatchup(ticks, ticks >= OVERLAY_MIN_TICKS, map, { closeTs: pre.ts, loginTs: nowMs() });
    }

    window.offlineStamp = stamp;
    window.offlinePreLoad = function () {
        if (!validSlot()) return null;
        return readAnchor(currentSlot);
    };
    window.offlineAfterLoad = function (pre) {
        try { maybeCatchup(pre); } catch (e) { console.warn('[AFK] offlineAfterLoad failed:', e); }
    };
    window.__afkKillTally = null;
    window.__afkGainTally = null;
    window.__afk = {
        version: 'stable-1.0.0',
        capHours: CAP_HOURS,
        stamp,
        readSlot: readAnchor,
        mapName,
        histKey,
        clearSlot(slot) {
            removeLS(tsKey(slot));
            removeLS(mapKey(slot));
            removeLS(roleKey(slot));
            removeLS(histKey(slot));
        },
        forceCatchup(minutes) {
            const map = (typeof mapState !== 'undefined' && mapState && mapState.current) || '';
            runCatchup(Math.floor((minutes || 10) * 60000 / TICK_MS), true, map, null);
        }
    };

    function installWrappers() {
        if (window.__afkWrappersInstalled) return;
        window.__afkWrappersInstalled = true;

        if (typeof window.loadGame === 'function') {
            const original = window.loadGame;
            window.loadGame = function () {
                const pre = (typeof window.offlinePreLoad === 'function') ? window.offlinePreLoad() : null;
                const ret = original.apply(this, arguments);
                if (pre && typeof window.offlineAfterLoad === 'function') window.offlineAfterLoad(pre);
                return ret;
            };
        }

        if (typeof window.saveGame === 'function') {
            const original = window.saveGame;
            window.saveGame = function () {
                const ret = original.apply(this, arguments);
                if (ret !== false && typeof window.offlineStamp === 'function') window.offlineStamp();
                return ret;
            };
        }

        if (typeof window.changeMap === 'function') {
            const original = window.changeMap;
            window.changeMap = function () {
                const ret = original.apply(this, arguments);
                if (typeof window.offlineStamp === 'function') window.offlineStamp();
                return ret;
            };
        }

        if (typeof window.killMob === 'function') {
            const original = window.killMob;
            window.killMob = function (idx) {
                const mob = mapState && mapState.mobs ? mapState.mobs[idx] : null;
                const ret = original.apply(this, arguments);
                if (window.__afkKillTally && mob && mob._dead && mob.n) {
                    window.__afkKillTally[mob.n] = (window.__afkKillTally[mob.n] || 0) + 1;
                }
                return ret;
            };
        }

        if (typeof window.gainItem === 'function') {
            const original = window.gainItem;
            window.gainItem = function () {
                const ret = original.apply(this, arguments);
                if (window.__afkGainTally && ret && ret.id) {
                    window.__afkGainTally[ret.id] = (window.__afkGainTally[ret.id] || 0) + (ret.cnt == null ? 1 : ret.cnt);
                }
                return ret;
            };
        }
    }

    installWrappers();
    setInterval(function () {
        try { if (validSlot() && state && state.running) stamp(); } catch (e) {}
    }, HEARTBEAT_MS);
    window.addEventListener('beforeunload', stamp);
    window.addEventListener('pagehide', stamp);

    console.log('[AFK] offline hooks OK — stable offline gains enabled, cap ' + CAP_HOURS + 'h.');
})();

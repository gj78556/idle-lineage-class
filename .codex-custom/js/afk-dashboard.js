/* Eight-slot application dashboard for the existing single-character game UI. */
(function () {
    'use strict';

    const SLOT_COUNT = 8;
    const OFFICIAL_OFFLINE_CAP_HOURS = 12;
    let refreshTimer = null;

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        })[c]);
    }

    function fmtNum(n) {
        try { return Math.floor(n || 0).toLocaleString(); }
        catch (e) { return String(Math.floor(n || 0)); }
    }

    function fmtAc(v) {
        return (v === '' || v == null || Number.isNaN(Number(v))) ? '-' : String(Math.floor(Number(v)));
    }

    function fmtIdle(ms) {
        ms = Math.max(0, ms || 0);
        const sec = Math.floor(ms / 1000);
        if (sec < 60) return '刚刚';
        const min = Math.floor(sec / 60);
        if (min < 60) return min + ' 分钟';
        const h = Math.floor(min / 60);
        const rm = min % 60;
        if (h < 24) return h + ' 小时' + (rm ? ' ' + rm + ' 分' : '');
        const d = Math.floor(h / 24);
        const rh = h % 24;
        return d + ' 天' + (rh ? ' ' + rh + ' 小时' : '');
    }

    function readSave(slot) {
        try {
            const raw = (typeof _lzGet === 'function') ? _lzGet('lineage_idle_save_' + slot) : localStorage.getItem('lineage_idle_save_' + slot);
            if (!raw) return null;
            const u = (typeof _saveUnwrap === 'function') ? _saveUnwrap(raw) : { payload: raw };
            if (!u || !u.payload) return null;
            return JSON.parse(u.payload);
        } catch (e) {
            return null;
        }
    }

    function avatarSrc(sum) {
        if (!sum) return '';
        const byClass = {
            royal: '王子',
            knight: '男騎士',
            mage: '男法師',
            elf: '男妖精',
            dark: '男黑暗妖精',
            illusion: '男幻術士',
            dragon: '男龍騎士',
            warrior: '男戰士'
        };
        const name = String(sum.avatar || byClass[sum.rawCls] || '').replace('黑妖', '黑暗妖精').replace('幻術師', '幻術士');
        return name ? 'assets/character/' + name + '.png' : '';
    }

    function avatarFallbackSrc(sum) {
        const cls = sum && (sum.cls || '').replace('黑妖', '黑暗妖精').replace('幻術師', '幻術士');
        return cls ? 'assets/logo/' + cls + 'icon.png' : '';
    }

    function mapName(id) {
        if (!id) return '';
        try {
            if (typeof mapEntryOf === 'function') {
                const ent = mapEntryOf(id);
                if (ent) return ent.t || id;
            }
        } catch (e) {}
        return id;
    }

    function slotAnchor(save) {
        const hunt = save && save.p && save.p.offlineHunt && typeof save.p.offlineHunt === 'object' ? save.p.offlineHunt : null;
        const profile = hunt && hunt.profile && typeof hunt.profile === 'object' ? hunt.profile : null;
        let map = hunt && hunt.map ? hunt.map : '';
        if (!map && profile && profile.map) map = profile.map;
        if (!map && save && save.ms) map = save.ms.current || '';
        const mapText = (hunt && hunt.mapName) || (profile && profile.mapName) || mapName(map) || '';
        const killsPerMin = profile ? Number(profile.killsPerMin || 0) : 0;
        return {
            map,
            mapText,
            ts: hunt && hunt.awaySince ? Number(hunt.awaySince) : 0,
            eligible: !!(hunt && hunt.eligible === true),
            profileReady: killsPerMin > 0
        };
    }

    function isSafeMap(map) {
        return !map || String(map).indexOf('town_') === 0;
    }

    function slotCard(slot) {
        const sum = (typeof slotSummary === 'function') ? slotSummary(slot) : null;
        const save = readSave(slot);
        if (!sum || !save) {
            return [
                '<article class="afk-slot-card empty">',
                '<div class="afk-slot-top">',
                '<div class="afk-avatar"></div>',
                '<div class="min-w-0"><div class="afk-slot-name">存档 ' + slot + '</div><div class="afk-slot-meta">空角色位</div></div>',
                '</div>',
                '<div class="afk-slot-body"><div class="afk-empty-note">可以在这里创建新角色，或导入已有进度。角色创建后会自动加入总览。</div></div>',
                '<div class="afk-slot-actions">',
                '<button class="afk-dash-btn" onclick="afkDashboardCreate(' + slot + ')">创建</button>',
                '<button class="afk-dash-btn" onclick="afkDashboardImport(' + slot + ')">导入</button>',
                '</div>',
                '</article>'
            ].join('');
        }

        const anchor = slotAnchor(save);
        const idleMs = anchor.ts ? Date.now() - anchor.ts : 0;
        const capHours = OFFICIAL_OFFLINE_CAP_HOURS;
        const map = anchor.map || (save.ms && save.ms.current) || '';
        const mapText = anchor.mapText || mapName(map) || '未记录';
        const pending = anchor.eligible && anchor.ts && !isSafeMap(map) && idleMs >= 60000;
        const idleText = pending ? '12 小时（加速）' : (anchor.ts ? fmtIdle(idleMs) : (anchor.profileReady ? '等待离线记录' : '需先实战记录'));
        const capped = idleMs >= capHours * 3600000;
        const mode = sum.classic ? '经典' : '一般';
        const name = sum.name || '未命名';
        const img = avatarSrc(sum);
        const fallbackImg = avatarFallbackSrc(sum);
        const ac = fmtAc(sum.ac);
        const offlineHint = anchor.profileReady ? '' : '<span class="afk-pill warn">需先实战记录</span>';
        const offlineDisabled = anchor.profileReady && !anchor.eligible && !isSafeMap(map) ? '<span class="afk-pill warn">官方挂机未启用</span>' : '';

        return [
            '<article class="afk-slot-card">',
            '<div class="afk-slot-top">',
            '<div class="afk-avatar">' + (img ? '<img src="' + esc(img) + '" alt="" onerror="' + (fallbackImg ? 'this.onerror=null;this.src=\'' + esc(fallbackImg) + '\';' : 'this.style.display=\'none\';') + '">' : '') + '</div>',
            '<div class="min-w-0">',
            '<div class="afk-slot-name">存档 ' + slot + ' · ' + esc(name) + '</div>',
            '<div class="afk-slot-meta">' + esc(sum.cls) + ' Lv.' + esc(sum.lv) + ' · ' + mode + '</div>',
            '</div>',
            '</div>',
            '<div class="afk-slot-body">',
            '<div class="afk-pill-row">',
            '<span class="afk-pill">地点：' + esc(mapText) + '</span>',
            '<span class="afk-pill ' + (pending ? 'good' : '') + '">挂机：' + esc(idleText) + '</span>',
            (capped ? '<span class="afk-pill warn">收益上限 ' + capHours + 'h</span>' : ''),
            offlineHint,
            offlineDisabled,
            '</div>',
            '<div class="afk-pill-row">',
            '<span class="afk-pill">金币 ' + fmtNum(sum.gold) + '</span>',
            '<span class="afk-pill">防御 ' + esc(ac) + '</span>',
            '</div>',
            '</div>',
            '<div class="afk-slot-actions">',
            '<button class="afk-dash-btn" onclick="afkDashboardEnter(' + slot + ')">进入</button>',
            '<button class="afk-dash-btn" onclick="afkDashboardOpenClassic(' + slot + ')">详情</button>',
            '</div>',
            '</article>'
        ].join('');
    }

    function renderDashboard() {
        const dash = document.getElementById('afk-dashboard');
        if (!dash) return;
        const cards = [];
        let filled = 0;
        for (let slot = 1; slot <= SLOT_COUNT; slot++) {
            if (typeof slotSummary === 'function' && slotSummary(slot)) filled++;
            cards.push(slotCard(slot));
        }
        dash.innerHTML = [
            '<header class="afk-dash-head">',
            '<div class="afk-dash-title">',
            '<h2>八角色总览</h2>',
            '<p>一个页面管理全部角色。进入角色时由原版离线收益系统结算，最高 ' + OFFICIAL_OFFLINE_CAP_HOURS + ' 小时。</p>',
            '</div>',
            '<div class="afk-dash-actions">',
            '<button class="afk-dash-btn" onclick="afkDashboardEnterFirst()" ' + (filled ? '' : 'disabled') + '>继续游戏</button>',
            '<button class="afk-dash-btn" onclick="afkDashboardOpenLoad()">原角色选择</button>',
            '<button class="afk-dash-btn" onclick="afkDashboardRefresh()">刷新</button>',
            '</div>',
            '</header>',
            '<section class="afk-slot-grid">' + cards.join('') + '</section>',
            '<footer class="afk-dashboard-foot">',
            '<span>已创建 ' + filled + ' / 8 个角色。原版挂机按最近实战效率折算，不再补跑完整战斗 tick。</span>',
            '<span>提示：安全区、Boss、PVP 与活动特殊掉落不计入离线狩猎收益。</span>',
            '</footer>'
        ].join('');
    }

    function ensureDashboard() {
        let dash = document.getElementById('afk-dashboard');
        if (dash) return dash;
        const stage = document.getElementById('login-art-stage');
        if (!stage) return null;
        dash = document.createElement('div');
        dash.id = 'afk-dashboard';
        stage.appendChild(dash);
        return dash;
    }

    function showDashboard() {
        const game = document.getElementById('game-screen');
        const load = document.getElementById('load-select-panel');
        const creation = document.getElementById('creation-panel');
        const slotPanel = document.getElementById('slot-select-panel');
        if (game && !game.classList.contains('hidden')) return;
        if ((load && !load.classList.contains('hidden')) || (creation && !creation.classList.contains('hidden')) || (slotPanel && !slotPanel.classList.contains('hidden'))) return;
        const dash = ensureDashboard();
        if (!dash) return;
        document.body.classList.add('afk-dashboard-ready');
        dash.classList.remove('hidden');
        renderDashboard();
    }

    function hideDashboard() {
        document.body.classList.remove('afk-dashboard-ready');
        const dash = document.getElementById('afk-dashboard');
        if (dash) dash.classList.add('hidden');
    }

    function firstFilledSlot() {
        for (let slot = 1; slot <= SLOT_COUNT; slot++) {
            if (typeof slotSummary === 'function' && slotSummary(slot)) return slot;
        }
        return 0;
    }

    window.afkDashboardRefresh = renderDashboard;
    window.afkDashboardEnter = function (slot) {
        if (!(typeof slotSummary === 'function' && slotSummary(slot))) return;
        hideDashboard();
        currentSlot = slot;
        loadGame();
    };
    window.afkDashboardEnterFirst = function () {
        const slot = firstFilledSlot();
        if (slot) window.afkDashboardEnter(slot);
    };
    window.afkDashboardCreate = function (slot) {
        if (typeof slotSummary === 'function' && slotSummary(slot)) {
            alert('这个存档位已有角色，请先到原角色选择页删除后再创建。');
            return;
        }
        hideDashboard();
        currentSlot = slot;
        if (typeof _loadSelectedSlot !== 'undefined') _loadSelectedSlot = slot;
        if (typeof _loadPage !== 'undefined') _loadPage = Math.floor((slot - 1) / 4);
        showCreation();
    };
    window.afkDashboardImport = function (slot) {
        hideDashboard();
        if (typeof openLoadSelect === 'function') openLoadSelect();
        if (typeof loadSetPage === 'function') loadSetPage(slot > 4 ? 2 : 1);
        if (typeof _loadSelectedSlot !== 'undefined') _loadSelectedSlot = slot;
        if (typeof renderLoadSelect === 'function') renderLoadSelect();
        if (typeof importSave === 'function') importSave(slot);
    };
    window.afkDashboardOpenLoad = function () {
        hideDashboard();
        if (typeof openLoadSelect === 'function') openLoadSelect();
    };
    window.afkDashboardOpenClassic = function (slot) {
        hideDashboard();
        if (typeof openLoadSelect === 'function') openLoadSelect();
        if (typeof loadSetPage === 'function') loadSetPage(slot > 4 ? 2 : 1);
        if (typeof loadSelectSlot === 'function') loadSelectSlot(slot);
    };

    function wrapReturn(name) {
        if (typeof window[name] !== 'function' || window[name].__afkDashboard) return;
        const original = window[name];
        const wrapped = function () {
            const ret = original.apply(this, arguments);
            setTimeout(showDashboard, 0);
            return ret;
        };
        wrapped.__afkDashboard = true;
        window[name] = wrapped;
    }

    function wrapExit(name) {
        if (typeof window[name] !== 'function' || window[name].__afkDashboard) return;
        const original = window[name];
        const wrapped = function () {
            hideDashboard();
            return original.apply(this, arguments);
        };
        wrapped.__afkDashboard = true;
        window[name] = wrapped;
    }

    function boot() {
        ensureDashboard();
        renderDashboard();
        showDashboard();
        wrapReturn('loadBackToMenu');
        wrapReturn('slotBackToMenu');
        wrapReturn('backToMenu');
        wrapExit('openLoadSelect');
        wrapExit('showCreation');
        refreshTimer = setInterval(renderDashboard, 30000);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();

    window.addEventListener('storage', function (ev) {
        if (!ev || !ev.key) return;
        if (ev.key.indexOf('lineage_idle_save_') === 0 || ev.key.indexOf('lineage_idle_offline_v1_') === 0) renderDashboard();
    });
    window.addEventListener('beforeunload', function () {
        if (refreshTimer) clearInterval(refreshTimer);
    });
})();

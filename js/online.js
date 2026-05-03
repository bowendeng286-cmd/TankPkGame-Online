function clampInt(value, min, max) {
    const n = Math.floor(Number(value));
    if (!Number.isFinite(n)) return min;
    return Math.max(min, Math.min(max, n));
}

class OnlineClient {
    constructor() {
        this.state = 'idle';
        this.serverUrl = this._loadServerUrl();
        this.ws = null;
        this._wsToken = 0;
        this.playerId = null;
        this.room = null;
        this.players = [];
        this.error = '';
        this.roomCodeInput = '';
        this.roomOptions = this._loadRoomOptions();
        this.pendingInputs = [];
        this.playerInputs = new Map();
        this.lastSnapshot = null;
        this.lastHeartbeat = 0;
        this.pendingAction = null;
        this._lastSnapshotSentAt = 0;
        this.snapshotIntervalMs = 50;
        this.role = 'guest';
        this.mode = 'lobby';
        this.joinMode = 'random';
        this._prevKeys = new Set();
        this._onMessage = null;
        this._onClose = null;
        this._onError = null;
        this.shouldStartGame = false;
    }

    activate() {
        this.state = 'choose';
        this.error = '';
        this.room = null;
        this.players = [];
        this.pendingInputs = [];
        this.playerInputs = new Map();
        this.lastSnapshot = null;
        this.pendingAction = null;
        this._lastSnapshotSentAt = 0;
        this.roomCodeInput = '';
        this.mode = 'lobby';
        this.joinMode = 'random';
        this.shouldStartGame = false;
    }

    deactivate() {
        this.disconnect();
    }

    _loadServerUrl() {
        try {
            const saved = localStorage.getItem('tankgame_online_server_url');
            if (saved) return saved;
            if (typeof location !== 'undefined' && /^https?:\/\//.test(location.origin)) {
                return location.origin.replace(/\/$/, '');
            }
        } catch {
        }
        return 'http://localhost:3000';
    }

    _saveServerUrl(url) {
        try {
            localStorage.setItem('tankgame_online_server_url', url);
        } catch {}
    }

    _loadRoomOptions() {
        try {
            const saved = JSON.parse(localStorage.getItem('tankgame_online_room_options') || 'null');
            if (saved && typeof saved === 'object') return this._normalizeRoomOptions(saved);
        } catch {}
        return this._normalizeRoomOptions({
            maxPlayers: 2,
            minCols: 6,
            minRows: 5,
            maxCols: 10,
            maxRows: 8
        });
    }

    _saveRoomOptions() {
        try {
            localStorage.setItem('tankgame_online_room_options', JSON.stringify(this.roomOptions));
        } catch {}
    }

    _normalizeRoomOptions(opts) {
        const next = {
            maxPlayers: clampInt(opts.maxPlayers, 2, 4),
            minCols: clampInt(opts.minCols, 3, 10),
            minRows: clampInt(opts.minRows, 3, 10),
            maxCols: clampInt(opts.maxCols, 3, 10),
            maxRows: clampInt(opts.maxRows, 3, 10)
        };
        if (next.minCols > next.maxCols) next.maxCols = next.minCols;
        if (next.minRows > next.maxRows) next.maxRows = next.minRows;
        return next;
    }

    connect(serverUrl) {
        let nextUrl = (serverUrl || this.serverUrl || '').trim().replace(/\/$/, '');
        if (!nextUrl) {
            this.error = t('connectionError');
            return false;
        }
        if (!/^[a-z]+:\/\//i.test(nextUrl)) {
            nextUrl = `http://${nextUrl}`;
        }
        this.serverUrl = nextUrl;
        this._saveServerUrl(nextUrl);

        let wsUrl = nextUrl;
        if (wsUrl.startsWith('https://')) wsUrl = wsUrl.replace(/^https:\/\//, 'wss://');
        else if (wsUrl.startsWith('http://')) wsUrl = wsUrl.replace(/^http:\/\//, 'ws://');
        else if (!wsUrl.startsWith('ws://') && !wsUrl.startsWith('wss://')) wsUrl = `ws://${wsUrl}`;

        const pendingAction = this.pendingAction;
        this.disconnect();
        this.pendingAction = pendingAction;
        const wsToken = this._wsToken;
        this.state = 'connecting';
        this.error = '';
        try {
            this.ws = new WebSocket(wsUrl);
        } catch (e) {
            this.state = 'error';
            this.error = e && e.message ? e.message : t('connectionError');
            this.ws = null;
            return false;
        }

        this._onMessage = (e) => {
            if (wsToken !== this._wsToken) return;
            this._handleMessage(e.data);
        };
        this._onClose = () => {
            if (wsToken !== this._wsToken) return;
            this.ws = null;
            if (this.state !== 'idle') {
                this.state = 'error';
                this.error = t('connectionError');
            }
        };
        this._onError = () => {
            if (wsToken !== this._wsToken) return;
            this.state = 'error';
            this.error = t('connectionError');
        };

        this.ws.addEventListener('message', this._onMessage);
        this.ws.addEventListener('close', this._onClose);
        this.ws.addEventListener('error', this._onError);
        this.ws.addEventListener('open', () => {
            if (wsToken !== this._wsToken) return;
            this.state = 'connected';
            this.send({ type: 'hello', name: 'Player' });
        }, { once: true });
        return true;
    }

    disconnect() {
        this._wsToken += 1;
        if (this.ws) {
            try {
                this.ws.close();
            } catch {}
        }
        this.ws = null;
        this.playerId = null;
        this.room = null;
        this.players = [];
        this.pendingInputs = [];
        this.playerInputs = new Map();
        this.lastSnapshot = null;
        this.pendingAction = null;
        this._lastSnapshotSentAt = 0;
        this.shouldStartGame = false;
        this.state = 'idle';
    }

    send(payload) {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
        this.ws.send(JSON.stringify(payload));
        return true;
    }

    isHost() {
        return !!(this.room && this.playerId != null && String(this.room.ownerId) === String(this.playerId));
    }

    sendSnapshot(snapshot, force = false) {
        if (!snapshot || !this.isHost() || !this.room) return false;
        const now = Date.now();
        if (!force && this._lastSnapshotSentAt && now - this._lastSnapshotSentAt < this.snapshotIntervalMs) {
            return false;
        }
        this._lastSnapshotSentAt = now;
        return this.send({
            type: 'snapshot',
            roomId: this.room.id,
            snapshot
        });
    }

    createRoom() {
        const opts = this.roomOptions;
        return this.send({
            type: 'create_room',
            maxPlayers: opts.maxPlayers,
            minCols: opts.minCols,
            minRows: opts.minRows,
            maxCols: opts.maxCols,
            maxRows: opts.maxRows,
            seed: Date.now()
        });
    }

    joinRoom(roomId) {
        return this.send({ type: 'join_room', roomId: roomId || this.roomCodeInput });
    }

    joinRandom() {
        return this.send({ type: 'join_random' });
    }

    toggleReady(ready) {
        return this.send({ type: 'toggle_ready', ready: !!ready });
    }

    startRoom() {
        return this.send({ type: 'start_room' });
    }

    leaveRoom() {
        const sent = this.send({ type: 'leave_room' });
        this.room = null;
        this.players = [];
        this.pendingInputs = [];
        this.playerInputs = new Map();
        this.lastSnapshot = null;
        this.shouldStartGame = false;
        this.state = this.ws && this.ws.readyState === WebSocket.OPEN ? 'connected' : 'idle';
        return sent;
    }

    updateRoomOptions(nextOptions) {
        this.roomOptions = this._normalizeRoomOptions(Object.assign({}, this.roomOptions, nextOptions));
        this._saveRoomOptions();
        return this.send({
            type: 'set_room_options',
            maxPlayers: this.roomOptions.maxPlayers,
            minCols: this.roomOptions.minCols,
            minRows: this.roomOptions.minRows,
            maxCols: this.roomOptions.maxCols,
            maxRows: this.roomOptions.maxRows
        });
    }

    handleInput(inputState) {
        if (!this.room || this.room.state !== 'playing') return;
        if (this.playerId != null) {
            this.playerInputs.set(String(this.playerId), Object.assign({}, inputState));
        }
        this.pendingInputs.push({
            frame: Date.now(),
            input: Object.assign({}, inputState)
        });
    }

    getInputForPlayer(playerId) {
        return this.playerInputs.get(String(playerId)) || {
            forward: false,
            backward: false,
            left: false,
            right: false,
            fire: false
        };
    }

    flushInputs() {
        if (this.pendingInputs.length === 0) return;
        const queue = this.pendingInputs.splice(0, this.pendingInputs.length);
        for (const item of queue) {
            this.send({ type: 'input', frame: item.frame, input: item.input });
        }
    }

    _runPendingAction() {
        const action = this.pendingAction;
        if (!action || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
        this.pendingAction = null;
        if (action.type === 'join_random') {
            this.joinRandom();
            return;
        }
        if (action.type === 'create_room') {
            this.createRoom();
            return;
        }
        if (action.type === 'join_room') {
            if (action.roomId) this.roomCodeInput = String(action.roomId).trim().toUpperCase();
            this.joinRoom(action.roomId || this.roomCodeInput);
        }
    }

    _handleMessage(raw) {
        let msg;
        try {
            msg = JSON.parse(raw);
        } catch {
            return;
        }

        switch (msg.type) {
            case 'welcome':
                this.playerId = msg.playerId;
                break;
            case 'hello':
                this.playerId = msg.playerId || this.playerId;
                this._runPendingAction();
                break;
            case 'room_state':
                if (!msg.room) {
                    this.room = null;
                    this.players = [];
                    this.state = 'connected';
                    break;
                }
                const roomPlayers = Array.isArray(msg.players) ? msg.players.map((player) => Object.assign({}, player)) : [];
                if (!this.room || String(this.room.id) !== String(msg.room.id)) {
                    this.playerInputs = new Map();
                    this.lastSnapshot = null;
                }
                this.room = Object.assign({}, msg.room, { players: roomPlayers });
                this.players = roomPlayers;
                this.state = this.room && this.room.state === 'playing' ? 'playing' : 'lobby';
                if (this.room && this.room.state === 'playing' && roomPlayers.length > 0) {
                    this.shouldStartGame = true;
                }
                break;
            case 'room_start':
                this.room = Object.assign({}, this.room || {}, msg.room || {}, {
                    players: Array.isArray(this.players) ? this.players.slice() : []
                });
                this.playerInputs = new Map();
                this.lastSnapshot = null;
                this.state = 'playing';
                if (Array.isArray(this.players) && this.players.length > 0 && this.room && this.room.state === 'playing') {
                    this.shouldStartGame = true;
                }
                break;
            case 'input':
                if (msg.playerId != null) {
                    this.playerInputs.set(String(msg.playerId), msg.input || {});
                }
                break;
            case 'snapshot':
                if (this.isHost() && msg.ownerId != null && String(msg.ownerId) === String(this.playerId)) {
                    break;
                }
                if (msg.roomId && this.room && String(msg.roomId) !== String(this.room.id)) {
                    break;
                }
                this.lastSnapshot = msg.snapshot || null;
                break;
            case 'error':
                this.state = 'error';
                this.error = msg.error || t('connectionError');
                break;
        }
    }

    buildGameConfig() {
        if (!this.room) return null;
        const roomPlayers = Array.isArray(this.players) && this.players.length
            ? this.players
            : (Array.isArray(this.room.players) ? this.room.players : []);
        const playerIds = roomPlayers.map((player) => String(player.id));
        const playerNames = roomPlayers.map((player, index) => player.name || `P${index + 1}`);
        return {
            online: true,
            roomId: this.room.id,
            seed: this.room.seed,
            winScore: DEFAULT_WIN_SCORE,
            playerCount: playerIds.length,
            mapSizeSettings: normalizeMapSizeSettings({
                minCols: this.room.minCols,
                minRows: this.room.minRows,
                maxCols: this.room.maxCols,
                maxRows: this.room.maxRows
            }),
            playerIds,
            playerNames,
            localPlayerId: this.playerId,
            humanCount: 1,
            aiCount: 0,
            singleControlMode: typeof loadSinglePlayerControlMode === 'function'
                ? loadSinglePlayerControlMode()
                : 'keyboard_arrows',
            difficulty: 'medium'
        };
    }
}

const Online = new OnlineClient();

class ModeSelectMenu {
    constructor() {
        this.row = 0;
        this.done = false;
        this.result = null;
        this._input = null;
        this._prevKeys = new Set();
        this._onTouchEnd = null;
    }

    activate(input) {
        this._input = input;
        this.row = 0;
        this.done = false;
        this.result = null;
        this._prevKeys = new Set();
        this._bindTouchEnd();
    }

    deactivate() {
        this._unbindTouchEnd();
    }

    _bindTouchEnd() {
        const input = this._input;
        if (!input || !input.touchEnabled || !input._canvas || this._onTouchEnd) return;
        this._onTouchEnd = (e) => {
            if (!e.changedTouches || !e.changedTouches.length) return;
            const pos = input._touchToCanvasCoords(e.changedTouches[0]);
            const layout = this._getLayout();
            for (let i = 0; i < layout.cards.length; i++) {
                const card = layout.cards[i];
                if (pos.x >= card.x && pos.x <= card.x + card.w && pos.y >= card.y && pos.y <= card.y + card.h) {
                    this.row = i;
                    this._confirm();
                    e.preventDefault();
                    return;
                }
            }
        };
        input._canvas.addEventListener('touchend', this._onTouchEnd, { passive: false });
    }

    _unbindTouchEnd() {
        if (this._onTouchEnd && this._input && this._input._canvas) {
            this._input._canvas.removeEventListener('touchend', this._onTouchEnd);
        }
        this._onTouchEnd = null;
    }

    update() {
        const input = this._input;
        const justPressed = (code) => {
            const down = input.isDown(code);
            const was = this._prevKeys.has(code);
            if (down && !was) {
                this._prevKeys.add(code);
                return true;
            }
            if (!down) this._prevKeys.delete(code);
            return false;
        };

        if (justPressed('ArrowUp') || justPressed('KeyW')) this.row = Math.max(0, this.row - 1);
        if (justPressed('ArrowDown') || justPressed('KeyS')) this.row = Math.min(1, this.row + 1);
        if (justPressed('Enter') || justPressed('Space')) this._confirm();
    }

    _confirm() {
        this.done = true;
        this.result = { target: this.row === 0 ? STATE.MENU : STATE.ONLINE_MENU };
    }

    draw(ctx) {
        ctx.save();
        ctx.fillStyle = Theme.colors.bg;
        ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
        const layout = this._getLayout();
        ctx.translate(VIEWPORT_OFFSET_X, VIEWPORT_OFFSET_Y);
        ctx.scale(VIEWPORT_SCALE, VIEWPORT_SCALE);

        TouchUI.drawTitle(ctx, t('chooseMode'), t('subtitle'), Theme.colors.tanks[0], 50);

        for (let i = 0; i < layout.cards.length; i++) {
            const card = layout.cards[i];
            const selected = i === this.row;
            const label = i === 0 ? t('localMode') : t('onlineMode');
            const subtitle = i === 0 ? t('localModeSubtitle') : t('onlineModeSubtitle');
            TouchUI.drawPanel(ctx, card.x, card.y, card.w, card.h, {
                radius: card.radius,
                fill: TouchUI.surfaceFill(0.98),
                border: colorWithAlpha(i === 0 ? Theme.colors.tanks[0] : Theme.colors.tanks[1], selected ? 0.75 : 0.28),
                inset: TouchUI.innerStroke(1),
                glowColor: selected ? colorWithAlpha(i === 0 ? Theme.colors.tanks[0] : Theme.colors.tanks[1], 0.3) : null,
                glowWidth: 2
            });
            ctx.save();
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = Theme.colors.text.primary;
            ctx.font = 'bold 34px monospace';
            ctx.fillText(label, card.x + card.w / 2, card.y + card.h / 2 - 18);
            ctx.fillStyle = Theme.colors.text.hint;
            ctx.font = '15px monospace';
            ctx.fillText(subtitle, card.x + card.w / 2, card.y + card.h / 2 + 18);
            ctx.restore();
        }

        ctx.restore();
    }

    _getLayout() {
        const cardW = Math.min(420, CANVAS_W - 120);
        const cardH = 120;
        const gap = 24;
        const startY = CANVAS_H / 2 - cardH - gap / 2;
        const x = CANVAS_W / 2 - cardW / 2;
        return {
            cards: [
                { x, y: startY, w: cardW, h: cardH, radius: 24 },
                { x, y: startY + cardH + gap, w: cardW, h: cardH, radius: 24 }
            ]
        };
    }
}

class OnlineLobbyMenu {
    constructor() {
        this.page = 'home';
        this.row = 0;
        this.done = false;
        this.result = null;
        this._input = null;
        this._prevKeys = new Set();
        this._onTouchEnd = null;
        this.message = '';
        this._roomView = { scroll: 0 };
    }

    activate(input) {
        this._input = input;
        this.page = 'home';
        this.row = 0;
        this.done = false;
        this.result = null;
        this.message = '';
        this._prevKeys = new Set();
        this._bindTouchEnd();
        this._syncFromClient();
    }

    deactivate() {
        this._unbindTouchEnd();
    }

    _bindTouchEnd() {
        const input = this._input;
        if (!input || !input.touchEnabled || !input._canvas || this._onTouchEnd) return;
        this._onTouchEnd = (e) => {
            if (!e.changedTouches || !e.changedTouches.length) return;
            const pos = input._touchToCanvasCoords(e.changedTouches[0]);
            const layout = this._getLayout();
            const cards = layout.cards;
            for (let i = 0; i < cards.length; i++) {
                const card = cards[i];
                if (pos.x >= card.x && pos.x <= card.x + card.w && pos.y >= card.y && pos.y <= card.y + card.h) {
                    this.row = i;
                    if (this.page === 'create' && i <= 4) {
                        this._adjustCreateOption(i, pos.x < card.x + card.w / 2 ? -1 : 1);
                    } else if (this.page === 'join' && i === 0) {
                        this._editRoomCode();
                    } else if (this.page === 'join' && i === 1) {
                        this._joinRoom();
                    } else {
                        this._confirm();
                    }
                    e.preventDefault();
                    return;
                }
            }
        };
        input._canvas.addEventListener('touchend', this._onTouchEnd, { passive: false });
    }

    _unbindTouchEnd() {
        if (this._onTouchEnd && this._input && this._input._canvas) {
            this._input._canvas.removeEventListener('touchend', this._onTouchEnd);
        }
        this._onTouchEnd = null;
    }

    _syncFromClient() {
        if (!Online.ws && this.page === 'room') {
            this.page = 'home';
            this.row = 0;
            this.message = '';
            return;
        }
        if (Online.room && this.page !== 'room') {
            this.page = 'room';
            this.row = 0;
            this.message = '';
        }
    }

    update() {
        this._syncFromClient();
        const input = this._input;
        const justPressed = (code) => {
            const down = input.isDown(code);
            const was = this._prevKeys.has(code);
            if (down && !was) {
                this._prevKeys.add(code);
                return true;
            }
            if (!down) this._prevKeys.delete(code);
            return false;
        };

        const maxRow = this._getLayout().cards.length - 1;
        if (justPressed('ArrowUp') || justPressed('KeyW')) this.row = Math.max(0, this.row - 1);
        if (justPressed('ArrowDown') || justPressed('KeyS')) this.row = Math.min(maxRow, this.row + 1);
        if (this.page === 'create') {
            if (justPressed('ArrowLeft') || justPressed('KeyA')) this._adjustCreateOption(this.row, -1);
            if (justPressed('ArrowRight') || justPressed('KeyD')) this._adjustCreateOption(this.row, 1);
        }
        if (justPressed('Enter') || justPressed('Space')) this._confirm();
        if (justPressed('Escape')) this._back();
    }

    _confirm() {
        if (this.page === 'home') {
            switch (this.row) {
                case 0:
                    this._connectOrEditServer();
                    return;
                case 1:
                    this._joinRandom();
                    return;
                case 2:
                    this.page = 'create';
                    this.row = 0;
                    return;
                case 3:
                    this.page = 'join';
                    this.row = 0;
                    return;
                default:
                    this.done = true;
                    this.result = { target: STATE.START_MENU };
                    return;
            }
        }

        if (this.page === 'create') {
            if (this.row === 5) {
                this._createRoom();
                return;
            }
            this._back();
            return;
        }

        if (this.page === 'join') {
            if (this.row === 0) {
                this._editRoomCode();
                return;
            }
            if (this.row === 1) {
                this._joinRoom();
                return;
            }
            this._back();
            return;
        }

        if (this.page === 'room') {
            if (!Online.room) {
                this.page = 'home';
                this.row = 0;
                return;
            }
            if (this.row === 0) {
                if (Online.room.ownerId === Online.playerId) {
                    Online.startRoom();
                } else {
                    Online.toggleReady(!(Online.players.find((p) => p.id === Online.playerId) || {}).ready);
                }
                return;
            }
            if (this.row === 1) {
                Online.leaveRoom();
                this.page = 'home';
                this.row = 0;
                return;
            }
            this._back();
        }
    }

    _back() {
        if (this.page === 'create' || this.page === 'join') {
            this.page = 'home';
            this.row = 0;
            return;
        }
        if (this.page === 'room') {
            if (Online.room) Online.leaveRoom();
            this.page = 'home';
            this.row = 0;
            return;
        }
        this.done = true;
        this.result = { target: STATE.START_MENU };
    }

    _connectOrEditServer() {
        const next = window.prompt(t('serverUrl'), Online.serverUrl || location.origin);
        if (!next) return;
        if (Online.connect(next)) {
            this.message = t('connecting');
        }
    }

    _joinRandom() {
        Online.pendingAction = { type: 'join_random' };
        if (!Online.ws || Online.ws.readyState !== WebSocket.OPEN) {
            this._connectOrEditServer();
            return;
        }
        Online._runPendingAction();
        this.message = t('matchmaking');
    }

    _editRoomCode() {
        const next = window.prompt(t('joinPrompt'), Online.roomCodeInput || '');
        if (next == null) return;
        Online.roomCodeInput = next.trim().toUpperCase();
    }

    _joinRoom() {
        if (!Online.roomCodeInput) {
            this._editRoomCode();
        }
        if (!Online.roomCodeInput) return;
        Online.pendingAction = { type: 'join_room', roomId: Online.roomCodeInput };
        if (!Online.ws || Online.ws.readyState !== WebSocket.OPEN) {
            this._connectOrEditServer();
            return;
        }
        Online._runPendingAction();
        this.message = t('connecting');
    }

    _createRoom() {
        Online.pendingAction = { type: 'create_room' };
        if (!Online.ws || Online.ws.readyState !== WebSocket.OPEN) {
            this._connectOrEditServer();
            return;
        }
        Online._runPendingAction();
        this.message = t('connecting');
    }

    _adjustCreateOption(row, direction) {
        const opts = Object.assign({}, Online.roomOptions);
        if (row === 0) opts.maxPlayers = clampInt(opts.maxPlayers + direction, 2, 4);
        if (row === 1) opts.minCols = clampInt(opts.minCols + direction, 3, 10);
        if (row === 2) opts.minRows = clampInt(opts.minRows + direction, 3, 10);
        if (row === 3) opts.maxCols = clampInt(opts.maxCols + direction, 3, 10);
        if (row === 4) opts.maxRows = clampInt(opts.maxRows + direction, 3, 10);
        if (opts.minCols > opts.maxCols) opts.maxCols = opts.minCols;
        if (opts.minRows > opts.maxRows) opts.maxRows = opts.minRows;
        Online.updateRoomOptions(opts);
    }

    draw(ctx) {
        ctx.save();
        ctx.fillStyle = Theme.colors.bg;
        ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
        ctx.translate(VIEWPORT_OFFSET_X, VIEWPORT_OFFSET_Y);
        ctx.scale(VIEWPORT_SCALE, VIEWPORT_SCALE);

        if (this.page === 'home') this._drawHome(ctx);
        else if (this.page === 'create') this._drawCreate(ctx);
        else if (this.page === 'join') this._drawJoin(ctx);
        else this._drawRoom(ctx);

        ctx.restore();
    }

    _drawHome(ctx) {
        TouchUI.drawTitle(ctx, t('onlineMode'), t('lobbySubtitle'), Theme.colors.tanks[1], 50);
        if (!Online.ws) {
            this._drawCenterHint(ctx, t('connecting'));
        }
        const layout = this._getLayout();
        const labels = [t('serverUrl'), t('randomMatch'), t('createRoom'), t('joinRoom'), t('backToModeSelect')];
        const subtitles = [
            Online.serverUrl,
            t('matchmaking'),
            t('customRoomTitle'),
            Online.roomCodeInput || t('joinPrompt'),
            ''
        ];
        for (let i = 0; i < layout.cards.length; i++) {
            this._drawCard(ctx, layout.cards[i], labels[i], subtitles[i], i === this.row, i);
        }
    }

    _drawCreate(ctx) {
        TouchUI.drawTitle(ctx, t('customRoomTitle'), t('customRoomSubtitle'), Theme.colors.tanks[0], 45);
        const layout = this._getCreateLayout();
        const items = [
            [t('roomMaxPlayers'), String(Online.roomOptions.maxPlayers)],
            [t('mapSizeMinCols'), `${Online.roomOptions.minCols}${t('mapSizeValueSuffix')}`],
            [t('mapSizeMinRows'), `${Online.roomOptions.minRows}${t('mapSizeValueSuffix')}`],
            [t('mapSizeMaxCols'), `${Online.roomOptions.maxCols}${t('mapSizeValueSuffix')}`],
            [t('mapSizeMaxRows'), `${Online.roomOptions.maxRows}${t('mapSizeValueSuffix')}`],
            [t('createRoom'), t('roomCodeHint')],
            [t('backToModeSelect'), '']
        ];
        for (let i = 0; i < layout.cards.length; i++) {
            this._drawAdjustCard(ctx, layout.cards[i], items[i][0], items[i][1], i === this.row, i);
        }
    }

    _drawJoin(ctx) {
        TouchUI.drawTitle(ctx, t('joinRoom'), t('roomCodeHint'), Theme.colors.tanks[1], 45);
        const layout = this._getJoinLayout();
        const items = [
            [t('roomCode'), Online.roomCodeInput || t('joinPrompt')],
            [t('joinRoom'), Online.roomCodeInput ? Online.roomCodeInput : t('joinPrompt')],
            [t('backToModeSelect'), '']
        ];
        for (let i = 0; i < layout.cards.length; i++) {
            this._drawAdjustCard(ctx, layout.cards[i], items[i][0], items[i][1], i === this.row, i);
        }
    }

    _drawRoom(ctx) {
        const room = Online.room;
        TouchUI.drawTitle(ctx, t('lobbyTitle'), room ? `${room.id} • ${room.state}` : t('roomWaiting'), Theme.colors.tanks[0], 45);
        const layout = this._getRoomLayout();
        const playerCount = room ? `${room.playerCount}/${room.maxPlayers}` : '--';
        const metaLines = [
            `${t('roomPlayers')}: ${playerCount}`,
            `${t('roomMapRange')}: ${room ? `${room.minCols}-${room.maxCols} x ${room.minRows}-${room.maxRows}` : '--'}`,
            `${t('serverUrl')}: ${Online.serverUrl}`
        ];

        this._drawPanel(ctx, layout.info, Theme.colors.tanks[0]);
        ctx.save();
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = Theme.colors.text.primary;
        ctx.font = '16px monospace';
        let y = layout.info.y + 20;
        for (const line of metaLines) {
            ctx.fillText(line, layout.info.x + 20, y);
            y += 24;
        }
        ctx.fillStyle = Theme.colors.text.hint;
        ctx.font = '13px monospace';
        ctx.fillText(this.message || t('roomCodeHint'), layout.info.x + 20, y + 8);
        ctx.restore();

        this._drawPanel(ctx, layout.players, Theme.colors.tanks[1]);
        ctx.save();
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = Theme.colors.text.primary;
        ctx.font = 'bold 18px monospace';
        ctx.fillText(t('roomPlayers'), layout.players.x + 18, layout.players.y + 16);
        ctx.font = '14px monospace';
        const players = room ? room.players : [];
        let py = layout.players.y + 50;
        for (const player of players) {
            const me = player.id === Online.playerId;
            ctx.fillStyle = me ? Theme.colors.tanks[0] : Theme.colors.text.secondary;
            ctx.fillText(`${me ? '>' : ' '} ${player.name} ${player.id === room.ownerId ? '(host)' : ''} ${player.ready ? '[ready]' : ''}`, layout.players.x + 18, py);
            py += 22;
        }
        ctx.restore();

        const actions = [
            room && room.ownerId === Online.playerId ? t('roomStart') : t('roomReady'),
            t('roomLeave'),
            t('backToModeSelect')
        ];
        for (let i = 0; i < layout.cards.length; i++) {
            const subtitle = i === 0
                ? (room && room.ownerId === Online.playerId ? t('roomStart') : t('roomReady'))
                : (i === 1 ? t('roomLeave') : t('backToModeSelect'));
            this._drawCard(ctx, layout.cards[i], actions[i], subtitle, i === this.row, i);
        }
    }

    _drawCard(ctx, card, label, subtitle, selected, index) {
        const accent = index % 2 === 0 ? Theme.colors.tanks[0] : Theme.colors.tanks[1];
        TouchUI.drawPanel(ctx, card.x, card.y, card.w, card.h, {
            radius: card.radius,
            fill: TouchUI.surfaceFill(0.98),
            border: colorWithAlpha(accent, selected ? 0.7 : 0.25),
            inset: TouchUI.innerStroke(1),
            glowColor: selected ? colorWithAlpha(accent, 0.28) : null,
            glowWidth: 2
        });
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = Theme.colors.text.primary;
        ctx.font = 'bold 28px monospace';
        ctx.fillText(label, card.x + card.w / 2, card.y + card.h / 2 - 10);
        ctx.fillStyle = Theme.colors.text.hint;
        ctx.font = '13px monospace';
        ctx.fillText(subtitle, card.x + card.w / 2, card.y + card.h / 2 + 16);
        ctx.restore();
    }

    _drawAdjustCard(ctx, card, label, value, selected, index) {
        const accent = index % 2 === 0 ? Theme.colors.tanks[0] : Theme.colors.tanks[1];
        TouchUI.drawPanel(ctx, card.x, card.y, card.w, card.h, {
            radius: card.radius,
            fill: TouchUI.surfaceFill(0.98),
            border: colorWithAlpha(accent, selected ? 0.7 : 0.25),
            inset: TouchUI.innerStroke(1),
            glowColor: selected ? colorWithAlpha(accent, 0.28) : null,
            glowWidth: 2
        });
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = Theme.colors.text.primary;
        ctx.font = 'bold 24px monospace';
        ctx.fillText(label, card.x + card.w / 2, card.y + card.h / 2 - 12);
        ctx.fillStyle = Theme.colors.text.hint;
        ctx.font = '13px monospace';
        ctx.fillText(value, card.x + card.w / 2, card.y + card.h / 2 + 14);
        ctx.restore();
    }

    _drawPanel(ctx, card, accent) {
        TouchUI.drawPanel(ctx, card.x, card.y, card.w, card.h, {
            radius: card.radius,
            fill: TouchUI.surfaceFill(0.98),
            border: colorWithAlpha(accent, 0.28),
            inset: TouchUI.innerStroke(1),
            glowColor: null,
            shadowBlur: 20
        });
    }

    _drawCenterHint(ctx, text) {
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = Theme.colors.text.hint;
        ctx.font = '14px monospace';
        ctx.fillText(text, CANVAS_W / 2, CANVAS_H - 70);
        ctx.restore();
    }

    _getLayout() {
        if (this.page === 'create') return this._getCreateLayout();
        if (this.page === 'join') return this._getJoinLayout();
        if (this.page === 'room') return this._getRoomLayout();

        const cardW = Math.min(440, CANVAS_W - 120);
        const cardH = 86;
        const gap = 16;
        const startY = CANVAS_H / 2 - (cardH * 5 + gap * 4) / 2;
        const x = CANVAS_W / 2 - cardW / 2;
        const cards = [];
        for (let i = 0; i < 5; i++) {
            cards.push({ x, y: startY + i * (cardH + gap), w: cardW, h: cardH, radius: 20 });
        }
        return { cards };
    }

    _getCreateLayout() {
        const cardW = Math.min(420, CANVAS_W - 120);
        const cardH = 72;
        const gap = 14;
        const startY = 140;
        const x = CANVAS_W / 2 - cardW / 2;
        const cards = [];
        for (let i = 0; i < 7; i++) {
            cards.push({ x, y: startY + i * (cardH + gap), w: cardW, h: cardH, radius: 18 });
        }
        return { cards };
    }

    _getJoinLayout() {
        const cardW = Math.min(420, CANVAS_W - 120);
        const cardH = 78;
        const gap = 14;
        const startY = 180;
        const x = CANVAS_W / 2 - cardW / 2;
        const cards = [];
        for (let i = 0; i < 3; i++) {
            cards.push({ x, y: startY + i * (cardH + gap), w: cardW, h: cardH, radius: 18 });
        }
        return { cards };
    }

    _getRoomLayout() {
        const left = { x: 50, y: 125, w: Math.min(420, CANVAS_W * 0.42), h: 260, radius: 24 };
        const right = { x: left.x + left.w + 16, y: 125, w: CANVAS_W - (left.x + left.w + 16) - 50, h: 260, radius: 24 };
        const bottom = { x: 50, y: 405, w: CANVAS_W - 100, h: 80, radius: 22 };
        return {
            info: left,
            players: right,
            cards: [
                { x: bottom.x, y: bottom.y, w: (bottom.w - 20) / 3, h: bottom.h, radius: 22 },
                { x: bottom.x + (bottom.w - 20) / 3 + 10, y: bottom.y, w: (bottom.w - 20) / 3, h: bottom.h, radius: 22 },
                { x: bottom.x + 2 * ((bottom.w - 20) / 3 + 10), y: bottom.y, w: (bottom.w - 20) / 3, h: bottom.h, radius: 22 }
            ]
        };
    }
}

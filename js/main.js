const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

// 全屏Canvas + 游戏区域居中
function fitCanvas() {
    // Canvas物理尺寸 = 窗口尺寸
    const targetWidth = controlsConfigCanvasLock ? controlsConfigCanvasLock.width : window.innerWidth;
    const targetHeight = controlsConfigCanvasLock ? controlsConfigCanvasLock.height : window.innerHeight;
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    
    // 计算游戏区域缩放和偏移（保持宽高比，居中显示）
    const scaleX = targetWidth / CANVAS_W;
    const scaleY = targetHeight / CANVAS_H;
    VIEWPORT_SCALE = Math.min(scaleX, scaleY);
    VIEWPORT_OFFSET_X = (targetWidth - CANVAS_W * VIEWPORT_SCALE) / 2;
    VIEWPORT_OFFSET_Y = (targetHeight - CANVAS_H * VIEWPORT_SCALE) / 2;
    
    // 更新触摸控制器布局（如果已初始化）
    if (typeof input !== 'undefined' && input && input.touchEnabled && config) {
        input.updateLayout(config.humanCount);
    }
}

const input = new InputManager();
input.bindCanvas(canvas);
const renderer = new Renderer(ctx);
const particles = new ParticleSystem();
const gameState = new GameState();
const menu = new Menu();
const modeSelectMenu = new ModeSelectMenu();
const onlineLobbyMenu = new OnlineLobbyMenu();
const controlsConfigUI = new ControlsConfigUI();

// 初始化完成后再设置resize监听和首次调用
window.addEventListener('resize', fitCanvas);
fitCanvas();

var maze = null;
var tanks = [];
var bullets = [];
var pickups = [];
var laserShots = [];
var aiControllers = [];
var muzzleFlashes = []; // {x, y, timer}
var config = null;
var controlsConfigCanvasLock = null;
var pickupSpawnTimer = 0;
var nextPickupId = 1;
var pendingVictoryTimer = null; // 胜利缓冲倒计时（null=未激活）
var pendingWinnerId = -1;       // 缓冲期触发时最后存活坦克ID（-1=无人存活）
var screenTransition = {
    active: false,
    phase: 'idle',
    alpha: 0,
    timer: 0,
    halfDuration: 0.11,
    switched: false,
    onMidpoint: null
};
var roundMessageAnim = {
    text: '',
    state: '',
    signature: '',
    startedAt: 0
};
var frameNow = performance.now();
var activeOnlineSession = null;

function syncRoundMessageAnimation(now, forceReset) {
    const isRoundMessageState = gameState.current === STATE.ROUND_PAUSE || gameState.current === STATE.GAME_OVER;
    if (!isRoundMessageState) {
        roundMessageAnim.text = '';
        roundMessageAnim.state = '';
        roundMessageAnim.signature = '';
        roundMessageAnim.startedAt = 0;
        return;
    }

    const signature = `${gameState.current}::${gameState.roundMessage || ''}`;
    if (forceReset || roundMessageAnim.signature !== signature) {
        roundMessageAnim.text = gameState.roundMessage || '';
        roundMessageAnim.state = gameState.current;
        roundMessageAnim.signature = signature;
        roundMessageAnim.startedAt = now != null ? now : performance.now();
    }
}

function beginScreenTransition(onMidpoint, duration) {
    const totalDuration = duration || 0.22;
    screenTransition.active = true;
    screenTransition.phase = 'out';
    screenTransition.alpha = 0;
    screenTransition.timer = 0;
    screenTransition.halfDuration = Math.max(0.01, totalDuration * 0.5);
    screenTransition.switched = false;
    screenTransition.onMidpoint = typeof onMidpoint === 'function' ? onMidpoint : null;
}

function updateScreenTransition(dt) {
    if (!screenTransition.active) return;

    screenTransition.timer += dt;
    const phaseDuration = screenTransition.halfDuration;
    const progress = clamp(screenTransition.timer / phaseDuration, 0, 1);
    const eased = 1 - Math.pow(1 - progress, 3);

    if (screenTransition.phase === 'out') {
        screenTransition.alpha = eased;
        if (progress >= 1) {
            if (!screenTransition.switched && screenTransition.onMidpoint) {
                screenTransition.onMidpoint();
            }
            screenTransition.switched = true;
            screenTransition.phase = 'in';
            screenTransition.timer = 0;
        }
        return;
    }

    screenTransition.alpha = 1 - eased;
    if (progress >= 1) {
        screenTransition.active = false;
        screenTransition.phase = 'idle';
        screenTransition.alpha = 0;
        screenTransition.timer = 0;
        screenTransition.onMidpoint = null;
    }
}

// ===== 初始化回合 =====
function useBaseUiCanvas() {
    if (COLS === BASE_COLS && ROWS === BASE_ROWS) return;
    setMapSize(BASE_COLS, BASE_ROWS);
    fitCanvas();
}

function useTouchMenuCanvas() {
    const targetCols = 16;
    const targetRows = 8;
    if (COLS === targetCols && ROWS === targetRows) return;
    setMapSize(targetCols, targetRows);
    fitCanvas();
}

function useMenuCanvasForCurrentInput() {
    if (input && input.touchEnabled) {
        useTouchMenuCanvas();
        return;
    }
    useBaseUiCanvas();
}

function randomizeRoundMapSize(mapSizeSettings) {
    const settings = normalizeMapSizeSettings(mapSizeSettings || getMapSizeSettings());
    const cols = randInt(settings.minCols, settings.maxCols);
    const rows = randInt(settings.minRows, settings.maxRows);
    setMapSize(cols, rows);
    fitCanvas();
}

function applyLocalDefaultMapSize() {
    const mapSizeSettings = getMapSizeSettings();
    const cols = randInt(mapSizeSettings.minCols, mapSizeSettings.maxCols);
    const rows = randInt(mapSizeSettings.minRows, mapSizeSettings.maxRows);
    setMapSize(cols, rows);
    fitCanvas();
}

function useOnlineRoundMapSize(mapSizeSettings) {
    randomizeRoundMapSize(mapSizeSettings);
}

function captureOnlineSnapshot() {
    if (!config || !config.online) return null;
    return {
        maze: maze ? {
            walls: maze.walls,
            hWalls: maze.hWalls,
            vWalls: maze.vWalls,
            cols: maze.cols,
            rows: maze.rows
        } : null,
        tanks: tanks.map((tank) => ({
            x: tank.x,
            y: tank.y,
            angle: tank.angle,
            color: tank.color,
            id: tank.id,
            alive: tank.alive,
            score: tank.score,
            shootTimer: tank.shootTimer,
            speed: tank.speed,
            turnSpeed: tank.turnSpeed,
            mouseControl: tank.mouseControl,
            keyboardMapIndex: tank.keyboardMapIndex,
            specialWeapon: tank.specialWeapon,
            input: tank.input,
            isAI: tank.isAI,
            onlinePlayerId: tank.onlinePlayerId,
            displayName: tank.displayName
        })),
        bullets: bullets.map((bullet) => ({
            x: bullet.x,
            y: bullet.y,
            vx: bullet.vx,
            vy: bullet.vy,
            radius: bullet.radius,
            ownerId: bullet.ownerId,
            bounces: bullet.bounces,
            maxBounces: bullet.maxBounces,
            alive: bullet.alive,
            lifetime: bullet.lifetime
        })),
        muzzleFlashes: muzzleFlashes.map((flash) => ({
            x: flash.x,
            y: flash.y,
            timer: flash.timer
        })),
        pickups: pickups.map((pickup) => ({
            id: pickup.id,
            type: pickup.type,
            x: pickup.x,
            y: pickup.y,
            radius: pickup.radius,
            spawnTime: pickup.spawnTime,
            landed: pickup.landed,
            alive: pickup.alive
        })),
        laserShots: laserShots.map((shot) => ({
            ownerId: shot.ownerId,
            speed: shot.speed,
            tailLength: shot.tailLength,
            beamWidth: shot.beamWidth,
            radius: shot.radius,
            distance: shot.distance,
            prevDistance: shot.prevDistance,
            alive: shot.alive,
            totalLength: shot.totalLength,
            bounceCount: shot.bounceCount,
            segments: shot.segments,
            bouncePoints: shot.bouncePoints
        })),
        particles: particles.particles.map((particle) => ({
            x: particle.x,
            y: particle.y,
            vx: particle.vx,
            vy: particle.vy,
            life: particle.life,
            maxLife: particle.maxLife,
            decay: particle.decay,
            size: particle.size,
            grow: particle.grow,
            color: particle.color,
            shape: particle.shape,
            lineWidth: particle.lineWidth,
            angle: particle.angle,
            spin: particle.spin,
            drag: particle.drag
        })),
        gameState: {
            current: gameState.current,
            pauseTimer: gameState.pauseTimer,
            roundMessage: gameState.roundMessage,
            winScore: gameState.winScore
        },
        pendingVictoryTimer,
        pendingWinnerId
    };
}

function applyOnlineSnapshot(snapshot) {
    if (!snapshot) return;
    if (snapshot.maze) {
        maze = snapshot.maze;
        if (maze.cols && maze.rows && (COLS !== maze.cols || ROWS !== maze.rows)) {
            setMapSize(maze.cols, maze.rows);
            fitCanvas();
        }
    }
    tanks = (snapshot.tanks || []).map((tank) => {
        const next = new Tank(tank.x, tank.y, tank.angle, tank.color, tank.id);
        Object.assign(next, tank);
        return next;
    });
    bullets = (snapshot.bullets || []).map((bullet) => {
        const next = new Bullet(bullet.x, bullet.y, 0, bullet.ownerId);
        Object.assign(next, bullet);
        return next;
    });
    muzzleFlashes = (snapshot.muzzleFlashes || []).map((flash) => ({
        x: flash.x,
        y: flash.y,
        timer: flash.timer
    }));
    pickups = (snapshot.pickups || []).map((pickup) => Object.assign({}, pickup));
    laserShots = (snapshot.laserShots || []).map((shot) => {
        const next = Object.assign(new LaserShot(0, 0, 0, shot.ownerId, snapshot.maze ? snapshot.maze.walls : []), shot);
        return next;
    });
    particles.particles = (snapshot.particles || []).map((particle) => new Particle(particle));
    if (snapshot.gameState) {
        gameState.current = snapshot.gameState.current || gameState.current;
        gameState.pauseTimer = snapshot.gameState.pauseTimer || 0;
        gameState.roundMessage = snapshot.gameState.roundMessage || '';
        gameState.winScore = snapshot.gameState.winScore || gameState.winScore;
    }
    pendingVictoryTimer = snapshot.pendingVictoryTimer != null ? snapshot.pendingVictoryTimer : pendingVictoryTimer;
    pendingWinnerId = snapshot.pendingWinnerId != null ? snapshot.pendingWinnerId : pendingWinnerId;
    config = config || {};
    config.online = true;
}

function resetNonOnlineState() {
    activeOnlineSession = null;
    clearRandomSeed();
}

function randomizeLocalRoundMapSize() {
    const cols = randInt(mapSizeSettings.minCols, mapSizeSettings.maxCols);
    const rows = randInt(mapSizeSettings.minRows, mapSizeSettings.maxRows);
    setMapSize(cols, rows);
    fitCanvas();
}

function buildLaserPreviewPath(tank) {
    if (!tank || !tank.alive || !tank.hasLaserWeapon() || !maze) return null;
    const muzzle = tank.getMuzzle();
    const fullPath = traceRicochetPath({
        x: muzzle.x,
        y: muzzle.y,
        vx: Math.cos(tank.angle) * LASER_SPEED,
        vy: Math.sin(tank.angle) * LASER_SPEED,
        radius: LASER_RADIUS,
        ownerId: tank.id
    }, maze.walls, LASER_PREVIEW_MAX_BOUNCES, getRicochetMaxDistance(LASER_PREVIEW_MAX_BOUNCES));

    if (!fullPath || fullPath.segments.length === 0) return fullPath;
    const cutoffPoint = fullPath.bouncePoints[LASER_PREVIEW_MAX_BOUNCES - 1];
    if (!cutoffPoint) return fullPath;

    return {
        segments: sliceRicochetSegments(fullPath.segments, 0, cutoffPoint.distance),
        bouncePoints: fullPath.bouncePoints.slice(0, LASER_PREVIEW_MAX_BOUNCES),
        totalLength: cutoffPoint.distance,
        finalState: fullPath.finalState
    };
}

function isPickupSpawnPointValid(point) {
    for (const wall of maze.walls) {
        const closest = closestPointOnSegment(point, { x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 });
        if (vecDist(point, closest) < PICKUP_RADIUS + PICKUP_SPAWN_WALL_BUFFER) return false;
    }

    for (const tank of tanks) {
        if (!tank.alive) continue;
        const safeRadius = Math.max(TANK_W, TANK_H) * 0.5 + PICKUP_RADIUS + PICKUP_SPAWN_TANK_BUFFER;
        if (vecDist(point, tank) < safeRadius) return false;
    }

    for (const pickup of pickups) {
        if (!pickup.alive) continue;
        if (vecDist(point, pickup) < pickup.radius + PICKUP_RADIUS + PICKUP_SPAWN_PICKUP_BUFFER) return false;
    }

    return true;
}

function spawnLaserPickup(point) {
    pickups.push({
        id: nextPickupId++,
        type: 'laser',
        x: point.x,
        y: point.y,
        radius: PICKUP_RADIUS,
        spawnTime: 0,
        landed: false,
        alive: true
    });
}

function attemptPickupSpawn() {
    if (pickups.filter(pickup => pickup.alive).length >= PICKUP_MAX_ACTIVE) return;

    const candidates = [];
    for (let row = 0; row < ROWS; row++) {
        for (let col = 0; col < COLS; col++) {
            const point = cellCenter(row, col);
            if (isPickupSpawnPointValid(point)) {
                candidates.push(point);
            }
        }
    }

    if (candidates.length === 0) return;
    shuffle(candidates);
    spawnLaserPickup(candidates[0]);
}

function updatePickups(dt) {
    pickupSpawnTimer -= dt;
    while (pickupSpawnTimer <= 0) {
        attemptPickupSpawn();
        pickupSpawnTimer += PICKUP_RESPAWN_INTERVAL;
    }

    for (const pickup of pickups) {
        if (!pickup.alive) continue;
        pickup.spawnTime += dt;
        if (!pickup.landed && pickup.spawnTime >= PICKUP_LAND_DURATION) {
            pickup.landed = true;
            particles.emitPickupLanding(pickup.x, pickup.y);
        }
    }
}

function collectPickups() {
    for (const pickup of pickups) {
        if (!pickup.alive || !pickup.landed) continue;
        for (const tank of tanks) {
            if (!tank.alive || tank.hasLaserWeapon()) continue;
            if (!pickupHitTank(pickup, tank)) continue;

            if (pickup.type === 'laser') {
                tank.giveLaserWeapon();
            }
            pickup.alive = false;
            break;
        }
    }

    pickups = pickups.filter(pickup => pickup.alive);
}

function startRound(mapSizeSettings) {
    randomizeRoundMapSize(mapSizeSettings);
    maze = generateMaze();
    bullets = [];
    pickups = [];
    laserShots = [];
    muzzleFlashes = [];
    particles.clear();
    pendingVictoryTimer = null;
    pendingWinnerId = -1;
    pickupSpawnTimer = PICKUP_FIRST_SPAWN_DELAY;
    // 生成重生点（间距≥3格）
    const spawns = _generateSpawns(tanks.length);
    tanks.forEach((t, i) => {
        t.respawn(spawns[i].x, spawns[i].y, randFloat(0, Math.PI * 2));
    });
    aiControllers.forEach(({ ctrl }) => {
        ctrl.state = 0;
        ctrl.path = [];
        ctrl.thinkTimer = 0;
        ctrl.shootCooldown = 0;
        ctrl.reactionTimer = 0;
        ctrl._cachedRicochet = null;
        ctrl._ricochetTimer = 0;
        ctrl._threatGraceTime = 0;
        ctrl._threatMemory = null;
        ctrl._attackStallTime = 0;
        ctrl._repositionTarget = null;
        ctrl._repositionTime = 0;
        ctrl._repositionCooldown = 0;
        ctrl._lastTankPos = null;
        ctrl._lastTargetId = -1;
        ctrl._turnLock = 0;
        ctrl._lastDodgeAction = null;
        ctrl._currentThreatForecasts = [];
        ctrl._pickupTargetId = -1;
    });
}

function _generateSpawns(count) {
    const positions = [];
    const allCells = [];
    for (let r = 0; r < ROWS; r++)
        for (let c = 0; c < COLS; c++)
            allCells.push({ r, c });
    shuffle(allCells);

    for (const cell of allCells) {
        const pos = cellCenter(cell.r, cell.c);
        let ok = true;
        for (const p of positions) {
            const cellDist = Math.abs(cell.r - Math.floor((p.y - MAZE_OFFSET_Y) / CELL_SIZE))
                           + Math.abs(cell.c - Math.floor((p.x - MAZE_OFFSET_X) / CELL_SIZE));
            if (cellDist < SPAWN_MIN_DIST) { ok = false; break; }
        }
        if (ok) positions.push(pos);
        if (positions.length >= count) break;
    }
    // fallback
    while (positions.length < count) {
        const cell = allCells[positions.length];
        positions.push(cellCenter(cell.r, cell.c));
    }
    return positions;
}

function applyHumanControlScheme(tank, playerIndex, cfg) {
    tank.mouseControl = false;
    tank.keyboardMapIndex = playerIndex < KEY_MAPS.length ? playerIndex : 0;

    if (input.touchEnabled) return;

    if (cfg.humanCount === 1) {
        const singleControlMode = cfg.singleControlMode || 'keyboard_arrows';
        if (singleControlMode === 'keyboard_wasd') {
            tank.keyboardMapIndex = 1;
            return;
        }
        if (singleControlMode === 'mouse') {
            tank.mouseControl = true;
            return;
        }
        tank.keyboardMapIndex = 0;
        return;
    }

    if (playerIndex === 2) {
        tank.mouseControl = true;
    }
}

// ===== 开始游戏 =====
function startGame(cfg) {
    clearRandomSeed();
    menu.deactivate();  // 移除菜单的触摸事件监听器
    modeSelectMenu.deactivate();
    onlineLobbyMenu.deactivate();
    input.reset();
    config = cfg;
    gameState.winScore = cfg.winScore;
    tanks = [];
    pickups = [];
    laserShots = [];
    aiControllers = [];
    const total = cfg.humanCount + cfg.aiCount;
    
    // 更新触摸控制器布局
    if (input.touchEnabled) {
        input.updateLayout(cfg.humanCount);
    }
    
    for (let i = 0; i < total; i++) {
        const t = new Tank(0, 0, 0, Theme.colors.tanks[i % Theme.colors.tanks.length], i);
        t.isAI = i >= cfg.humanCount;
        if (!t.isAI) applyHumanControlScheme(t, i, cfg);
        tanks.push(t);
    }
    for (let i = cfg.humanCount; i < total; i++) {
        aiControllers.push({ tank: tanks[i], ctrl: new AIController(cfg.difficulty) });
    }
    gameState.transitionTo(STATE.PLAYING);
    startRound();
}

function startOnlineGame(cfg) {
    activeOnlineSession = Online;
    setRandomSeed(cfg.seed);
    menu.deactivate();
    modeSelectMenu.deactivate();
    onlineLobbyMenu.deactivate();
    input.reset();
    config = cfg;
    gameState.winScore = cfg.winScore;
    tanks = [];
    pickups = [];
    laserShots = [];
    aiControllers = [];
    bullets = [];
    particles.clear();
    muzzleFlashes = [];
    pendingVictoryTimer = null;
    pendingWinnerId = -1;
    maze = null;
    if (cfg.mapSizeSettings) {
        setMapSize(cfg.mapSizeSettings.minCols, cfg.mapSizeSettings.minRows);
        fitCanvas();
    }
    tanks = [];
    const total = cfg.playerCount || (cfg.playerIds ? cfg.playerIds.length : 0);
    const isHost = Online.room && String(Online.room.ownerId) === String(Online.playerId);
    gameState.pauseTimer = 0;
    gameState.roundMessage = '';
    gameState.transitionTo(STATE.PLAYING);
    for (let i = 0; i < total; i++) {
        const t = new Tank(0, 0, 0, Theme.colors.tanks[i % Theme.colors.tanks.length], i);
        t.isAI = false;
        t.onlinePlayerId = cfg.playerIds ? cfg.playerIds[i] : String(i + 1);
        if (String(t.onlinePlayerId) === String(Online.playerId)) {
            applyHumanControlScheme(t, 0, { humanCount: 1, singleControlMode: cfg.singleControlMode });
        }
        tanks.push(t);
    }
    if (input.touchEnabled) input.updateLayout(1);
    if (isHost) {
        startRound(cfg.mapSizeSettings);
        activeOnlineSession.sendSnapshot(captureOnlineSnapshot());
    } else {
        bullets = [];
        pickups = [];
        laserShots = [];
        particles.clear();
    }
}

// ===== 读取人类输入 =====
function readHumanInput() {
    if (config && config.online && activeOnlineSession) {
        for (let i = 0; i < tanks.length; i++) {
            const t = tanks[i];
            const playerId = config.playerIds ? config.playerIds[i] : String(i + 1);
            t.input = activeOnlineSession.getInputForPlayer(playerId);
        }
        const localTank = tanks.find((tank) => String(tank.onlinePlayerId) === String(activeOnlineSession.playerId));
        if (localTank) {
            if (input.touchEnabled) {
                const joystick = input.joysticks[0];
                const fireButton = input.fireButtons[0];
                const moveRange = Math.max(joystick.maxDistance - joystick.deadZone, 1);
                const touchMoveStrength = joystick.active
                    ? clamp((joystick.distance - joystick.deadZone) / moveRange, 0, 1)
                    : 0;
                localTank._mouseTargetAngle = joystick.angle;
                localTank._touchTargetControl = !!joystick.active;
                localTank._touchMoveStrength = touchMoveStrength;
                localTank.input = {
                    forward: joystick.active && touchMoveStrength > 0,
                    backward: false,
                    left: false,
                    right: false,
                    fire: fireButton.active
                };
                localTank.mouseControl = joystick.active;
            } else {
                localTank._touchTargetControl = false;
                localTank._touchMoveStrength = 0;
                if (localTank.mouseControl) {
                    const dx = input.mouseX - localTank.x;
                    const dy = input.mouseY - localTank.y;
                    const dist = Math.sqrt(dx * dx + dy * dy);
                    localTank._mouseTargetAngle = Math.atan2(dy, dx);
                    localTank.input = {
                        forward: dist > MOUSE_DEAD_ZONE,
                        backward: false,
                        left: false,
                        right: false,
                        fire: input.mouseDown
                    };
                } else {
                    const keyboardMapIndex = localTank.keyboardMapIndex != null ? localTank.keyboardMapIndex : 0;
                    const km = KEY_MAPS[keyboardMapIndex] || KEY_MAPS[0];
                    localTank.input = {
                        forward: input.isDown(km.up),
                        backward: input.isDown(km.down),
                        left: input.isDown(km.left),
                        right: input.isDown(km.right),
                        fire: input.isDown(km.fire)
                    };
                }
            }
            activeOnlineSession.handleInput(localTank.input);
        }
        return;
    }

    for (let i = 0; i < Math.min(config.humanCount, tanks.length); i++) {
        const t = tanks[i];
        t._touchTargetControl = false;
        t._touchMoveStrength = 0;
        if (!t.alive) { t.input = { forward:false, backward:false, left:false, right:false, fire:false }; continue; }

        // 触摸控制（支持双玩家）
        if (input.touchEnabled && i < 2) {
            const joystick = input.joysticks[i];
            const fireButton = input.fireButtons[i];
            
            if (joystick.active) {
                // 摇杆激活：处理移动和旋转
                t._mouseTargetAngle = joystick.angle;
                t._touchTargetControl = true;
                const moveRange = Math.max(joystick.maxDistance - joystick.deadZone, 1);
                const touchMoveStrength = clamp((joystick.distance - joystick.deadZone) / moveRange, 0, 1);
                t._touchMoveStrength = touchMoveStrength;
                
                // 使用摇杆的死区参数：死区内只旋转不移动
                if (touchMoveStrength <= 0) {
                    // 死区内：只旋转，不移动
                    t.input.forward = false;
                } else {
                    // 死区外：旋转 + 线性增速移动
                    t.input.forward = true;
                }
                
                t.input.backward = false;
                t.input.left = false;
                t.input.right = false;
                t.mouseControl = true;
            } else {
                // 摇杆未激活：坦克静止
                t.input.forward = false;
                t.input.backward = false;
                t.input.left = false;
                t.input.right = false;
                t.mouseControl = false;
            }
            
            // 开火按钮独立处理（无论摇杆是否激活）
            t.input.fire = fireButton.active;
            continue;
        }

        // Player 3 鼠标控制
        if (t.mouseControl) {
            const dx = input.mouseX - t.x;
            const dy = input.mouseY - t.y;
            const dist = Math.sqrt(dx * dx + dy * dy);
            // 鼠标模式：记录目标角度，由物理力矩驱动旋转
            t._mouseTargetAngle = Math.atan2(dy, dx);
            t.input.forward = dist > MOUSE_DEAD_ZONE;
            t.input.backward = false;
            t.input.left = false;
            t.input.right = false;
            t.input.fire = input.mouseDown;
            continue;
        }

        // 键盘控制
        const keyboardMapIndex = t.keyboardMapIndex != null ? t.keyboardMapIndex : i;
        const km = KEY_MAPS[keyboardMapIndex] || KEY_MAPS[0];
        t.input.forward  = input.isDown(km.up);
        t.input.backward = input.isDown(km.down);
        t.input.left     = input.isDown(km.left);
        t.input.right    = input.isDown(km.right);
        t.input.fire     = input.isDown(km.fire);
    }
}

// ===== 游戏更新 =====
function updateGame(dt) {
    readHumanInput();
    if (config && config.online && activeOnlineSession) {
        activeOnlineSession.flushInputs();
        if (!activeOnlineSession.isHost()) {
            return;
        }
    }
    updatePickups(dt);

    // AI 更新
    for (const { tank, ctrl } of aiControllers) {
        if (!tank.alive) continue;
        tank.input = { forward:false, backward:false, left:false, right:false, fire:false };
        ctrl.update(dt, tank, tanks, bullets, pickups, laserShots, maze);
    }

    // 坦克更新（线性移动 + 冲量碰撞）
    for (const t of tanks) {
        if (!t.alive) continue;

        // 射击
        if (t.input.fire && t.canShoot()) {
            const muzzle = t.getMuzzle();
            if (t.hasLaserWeapon()) {
                laserShots.push(new LaserShot(muzzle.x, muzzle.y, t.angle, t.id, maze.walls));
                t.consumeLaserWeapon();
            } else {
                bullets.push(new Bullet(muzzle.x, muzzle.y, t.angle, t.id));
            }
            t.resetShootTimer();
            muzzleFlashes.push({ x: muzzle.x, y: muzzle.y, timer: 0.08 });
        }

        // 1. 计算输入期望的角速度
        let inputOmega;
        if (t.mouseControl) {
            const targetAngle = t._mouseTargetAngle || t.angle;
            const diff = angleDiff(t.angle, targetAngle);
            const maxTargetOmega = t._touchTargetControl
                ? TANK_TURN_SPEED * TOUCH_TARGET_OMEGA_MULTIPLIER
                : TANK_TURN_SPEED * 3;
            inputOmega = clamp(diff * 8, -maxTargetOmega, maxTargetOmega);
        } else {
            inputOmega = 0;
            if (t.input.left) inputOmega = -t.turnSpeed;
            if (t.input.right) inputOmega = t.turnSpeed;
        }

        // 2. 混合：输入角速度 + 碰撞残余角速度（保留碰撞弹开效果）
        let collisionOmega = (t.omega - (t._lastInputOmega || 0)) * 0.3;
        // 碰撞残余与输入方向相反时丢弃（避免累积阻力导致转不动）
        if (inputOmega !== 0 && collisionOmega !== 0 && Math.sign(collisionOmega) !== Math.sign(inputOmega)) {
            collisionOmega = 0;
        }
        t.omega = inputOmega + collisionOmega;
        t._lastInputOmega = inputOmega;

        // 3. 预测式炮管防穿墙：如果旋转后炮管会碰墙，限制 omega
        if (t.omega !== 0 && maze) {
            const predictedAngle = t.angle + t.omega * dt;
            if (wouldBarrelCollide(t, predictedAngle, maze.walls)) {
                t.omega = findMaxSafeOmega(t, t.omega, dt, maze.walls);
            }
        }

        // 4. 设移动速度（混合输入 + 碰撞残余）
        const collisionVx = t.vx - (t._lastInputVx || 0);
        const collisionVy = t.vy - (t._lastInputVy || 0);

        let move = 0;
        if (t.input.forward) move = t._touchTargetControl ? t._touchMoveStrength : 1;
        else if (t.input.backward) move = -0.6;

        let inputVx, inputVy;
        if (move !== 0) {
            inputVx = Math.cos(t.angle) * t.speed * move;
            inputVy = Math.sin(t.angle) * t.speed * move;
        } else {
            inputVx = 0;
            inputVy = 0;
        }

        // 混合：输入速度 + 碰撞残余（衰减保留，让坦克旋转时自然滑离墙壁）
        t.vx = inputVx + collisionVx * 0.3;
        t.vy = inputVy + collisionVy * 0.3;
        t._lastInputVx = inputVx;
        t._lastInputVy = inputVy;

        // 碰撞残余很小时清零，避免无限漂移
        if (move === 0 && Math.abs(t.vx) < 0.5 && Math.abs(t.vy) < 0.5) {
            t.vx = 0;
            t.vy = 0;
        }

        // 3. 速度积分 → 更新位置和角度
        t.integrateVelocity(dt);

        // 4. 冷却计时
        t.update(dt);
    }

    // 5. 碰撞检测与响应（迭代多次）
    for (let iter = 0; iter < PHYSICS_ITERATIONS; iter++) {
        for (const t of tanks) {
            if (!t.alive) continue;
            resolveTankWallPhysics(t, maze.walls);
        }
        for (let i = 0; i < tanks.length; i++)
            for (let j = i + 1; j < tanks.length; j++)
                resolveTankTankPhysics(tanks[i], tanks[j]);
    }

    // 6. 硬约束安全网（确保绝不穿墙）
    for (const t of tanks) {
        if (!t.alive) continue;
        hardConstraintWalls(t, maze.walls);
    }
    collectPickups();

    // 子弹更新
    for (const b of bullets) {
        b.update(dt, maze.walls);
    }
    for (const shot of laserShots) {
        if (!shot.alive) continue;
        const previousBounceCount = shot.bounceCount;
        shot.update(dt);
        if (shot.bounceCount > previousBounceCount) {
            for (let i = previousBounceCount; i < shot.bounceCount; i++) {
                const bounce = shot.bouncePoints[i];
                if (bounce) particles.emitLaserBounce(bounce.x, bounce.y);
            }
        }
    }

    // 子弹-坦克碰撞
    for (const b of bullets) {
        if (!b.alive) continue;
        for (const t of tanks) {
            if (!t.alive) continue;
            if (bulletHitTank(b, t)) {
                b.alive = false;
                t.kill();
                particles.emit(t.x, t.y, t.color);
                renderer.shake(1);
                break;
            }
        }
    }

    // 清理死亡子弹
    for (const shot of laserShots) {
        if (!shot.alive) continue;
        for (const t of tanks) {
            if (!t.alive) continue;
            const hitInfo = laserHitTank(shot, t);
            if (!hitInfo) continue;
            t.kill();
            particles.emit(t.x, t.y, t.color);
            renderer.shake(1);
        }
    }

    bullets = bullets.filter(b => b.alive);
    laserShots.forEach(shot => shot.finishFrame());
    laserShots = laserShots.filter(shot => shot.alive);

    // 闪光更新
    for (let i = muzzleFlashes.length - 1; i >= 0; i--) {
        muzzleFlashes[i].timer -= dt;
        if (muzzleFlashes[i].timer <= 0) muzzleFlashes.splice(i, 1);
    }

    particles.update(dt);

    // 回合检测（带缓冲期）
    const alive = tanks.filter(t => t.alive);
    if (pendingVictoryTimer === null && alive.length <= 1 && tanks.length > 1) {
        // 启动缓冲期，记录当前最后存活者
        pendingVictoryTimer = VICTORY_GRACE_TIME;
        pendingWinnerId = alive.length === 1 ? alive[0].id : -1;
    }
    if (pendingVictoryTimer !== null) {
        pendingVictoryTimer -= dt;
        if (pendingVictoryTimer <= 0) {
            // 缓冲期结束，重新检测存活状态
            const pendingWinner = pendingWinnerId >= 0 ? tanks.find(t => t.id === pendingWinnerId) : null;
            const stillAlive = pendingWinner && pendingWinner.alive;
            if (stillAlive) {
                pendingWinner.score++;
                const winner = tanks.find(tk => tk.score >= gameState.winScore);
                if (winner) {
                    const label = winner.isAI ? t('ai') : `P${winner.id + 1}`;
                    gameState.pauseTimer = 0;
                    gameState.transitionTo(STATE.GAME_OVER, `${label} ${t('winsGame')}`);
                    syncRoundMessageAnimation(frameNow, true);
                } else {
                    const label = pendingWinner.isAI ? t('ai') : ('P' + (pendingWinner.id + 1));
                    gameState.startPause(ROUND_PAUSE_TIME, `${label} ${t('scores')}`);
                    syncRoundMessageAnimation(frameNow, true);
                }
            } else {
                // 最后存活者也死了，平局
                gameState.startPause(ROUND_PAUSE_TIME, t('draw'));
                syncRoundMessageAnimation(frameNow, true);
            }
            pendingVictoryTimer = null;
            pendingWinnerId = -1;
        }
    }

    if (config && config.online && activeOnlineSession && activeOnlineSession.isHost() && maze) {
        activeOnlineSession.sendSnapshot(captureOnlineSnapshot());
    }
}

// ===== 绘制 =====
function drawGame(now = frameNow) {
    renderer.clear();
    renderer.drawGrid();
    renderer.drawWalls(maze.walls);
    renderer.drawPickups(pickups);
    for (const t of tanks) {
        const preview = buildLaserPreviewPath(t);
        if (preview) renderer.drawLaserPreview(preview, t.color);
    }
    for (const t of tanks) {
        renderer.drawTank(t);
        renderer.drawTankWeaponBadge(t);
    }
    for (const b of bullets) renderer.drawBullet(b);
    for (const shot of laserShots) renderer.drawLaserShot(shot);
    for (const f of muzzleFlashes) renderer.drawMuzzleFlash(f.x, f.y);
    particles.draw(ctx);
    renderer.drawScoreboardTop(tanks);

    if (gameState.current === STATE.ROUND_PAUSE || gameState.current === STATE.GAME_OVER) {
        const messageProgress = clamp((now - roundMessageAnim.startedAt) / 220, 0, 1);
        renderer.drawRoundMessage(gameState.roundMessage, gameState.current === STATE.GAME_OVER, input.isTouchDevice, messageProgress);
    }
    renderer.endFrame();

    // 触摸控制器作为 HUD 叠加层绘制，避免随地图视口缩放变化。
    if (input.touchEnabled && gameState.current === STATE.PLAYING) {
        for (let i = 0; i < Math.min(config.humanCount, 2); i++) {
            renderer.drawTouchJoystick(input.joysticks[i], i);
            renderer.drawTouchFireButton(input.fireButtons[i], tanks[i], i);
        }
    }
}

function drawOnlineGame(now = frameNow) {
    if (Online.lastSnapshot) {
        applyOnlineSnapshot(Online.lastSnapshot);
        Online.lastSnapshot = null;
    }
    if (!maze || !maze.walls || !tanks.length) {
        renderer.clear();
        renderer.drawGrid();
        renderer.drawScreenTransitionOverlay(0.08);
        ctx.save();
        ctx.fillStyle = Theme.colors.text.primary;
        ctx.font = 'bold 24px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(t('roomWaiting'), CANVAS_W / 2, CANVAS_H / 2);
        ctx.restore();
        return;
    }
    drawGame(now);
}

// ===== 主循环 =====
var lastTime = 0;
modeSelectMenu.activate(input);
menu.activate(input);

function gameLoop(timestamp) {
    const dt = Math.min((timestamp - lastTime) / 1000, 0.05);
    lastTime = timestamp;
    frameNow = timestamp;
    updateScreenTransition(dt);
    syncRoundMessageAnimation(frameNow);

    switch (gameState.current) {
        case STATE.START_MENU:
            useBaseUiCanvas();
            modeSelectMenu.update();
            modeSelectMenu.draw(ctx);
            if (modeSelectMenu.done) {
                const target = modeSelectMenu.result && modeSelectMenu.result.target;
                modeSelectMenu.done = false;
                if (target === STATE.MENU) {
                    modeSelectMenu.deactivate();
                    menu.activate(input);
                    gameState.transitionTo(STATE.MENU);
                } else if (target === STATE.ONLINE_MENU) {
                    modeSelectMenu.deactivate();
                    onlineLobbyMenu.activate(input);
                    gameState.transitionTo(STATE.ONLINE_MENU);
                }
            }
            break;
        case STATE.MENU:
            useMenuCanvasForCurrentInput();
            menu.update();
            menu.draw(ctx);
            if (menu.done && !screenTransition.active) {
                beginScreenTransition(() => startGame(menu.result), 0.22);
            }
            if (menu.openSettings) {
                gameState.transitionTo(STATE.SETTINGS);
                menu.openSettings = false;
            }
            break;
        case STATE.ONLINE_MENU:
            useMenuCanvasForCurrentInput();
            onlineLobbyMenu.update();
            onlineLobbyMenu.draw(ctx);
            if (Online.shouldStartGame && !screenTransition.active) {
                const cfg = Online.buildGameConfig();
                Online.shouldStartGame = false;
                beginScreenTransition(() => startOnlineGame(cfg), 0.22);
            }
            if (onlineLobbyMenu.done) {
                const target = onlineLobbyMenu.result && onlineLobbyMenu.result.target;
                onlineLobbyMenu.done = false;
                if (target === STATE.START_MENU) {
                    onlineLobbyMenu.deactivate();
                    modeSelectMenu.activate(input);
                    gameState.transitionTo(STATE.START_MENU);
                }
            }
            break;
        case STATE.SETTINGS:
            useMenuCanvasForCurrentInput();
            menu.update();
            menu.draw(ctx);
            if (menu.openControlsConfig) {
                gameState.transitionTo(STATE.CONTROLS_CONFIG);
                controlsConfigCanvasLock = { width: canvas.width, height: canvas.height };
                fitCanvas();
                controlsConfigUI.activate(input);
                menu.openControlsConfig = false;
            }
            if (menu.page === 'main') {
                gameState.transitionTo(STATE.MENU);
            }
            break;
        case STATE.CONTROLS_CONFIG:
            useBaseUiCanvas();
            controlsConfigUI.update(dt);
            controlsConfigUI.draw(ctx);
            if (controlsConfigUI.done) {
                controlsConfigUI.deactivate();
                controlsConfigCanvasLock = null;
                fitCanvas();
                // 如果保存了配置，重新加载到 input
                if (controlsConfigUI.saved && config) {
                    input.updateLayout(config.humanCount);
                }
                gameState.transitionTo(STATE.SETTINGS);
            }
            break;
        case STATE.PLAYING:
            if (config && config.online) {
                updateGame(dt);
                drawOnlineGame(frameNow);
                break;
            }
            updateGame(dt);
            drawGame(frameNow);
            break;
        case STATE.ROUND_PAUSE:
            if (config && config.online && activeOnlineSession) {
                if (activeOnlineSession.isHost()) {
                    particles.update(dt);
                    drawOnlineGame(frameNow);
                    if (gameState.update(dt)) {
                        startRound();
                        gameState.transitionTo(STATE.PLAYING);
                        syncRoundMessageAnimation(frameNow);
                        activeOnlineSession.sendSnapshot(captureOnlineSnapshot());
                    }
                } else {
                    drawOnlineGame(frameNow);
                }
                break;
            }
            particles.update(dt);
            drawGame(frameNow);
            if (gameState.update(dt)) {
                startRound();
                gameState.transitionTo(STATE.PLAYING);
                syncRoundMessageAnimation(frameNow);
            }
            break;
        case STATE.GAME_OVER:
            if (config && config.online && activeOnlineSession) {
                gameState.pauseTimer += dt;
                drawOnlineGame(frameNow);
                if (activeOnlineSession.isHost()) {
                    activeOnlineSession.sendSnapshot(captureOnlineSnapshot());
                }
            } else {
                gameState.pauseTimer += dt;
                drawGame(frameNow);
            }
            // 按 Enter 或点击屏幕返回菜单 (延迟0.5s防误触)
            if ((input.isDown('Enter') || input.consumeScreenTap()) && gameState.pauseTimer > 0.5 && !screenTransition.active) {
                beginScreenTransition(() => {
                    input.reset();
                    gameState.transitionTo(STATE.MENU);
                    syncRoundMessageAnimation(frameNow);
                    menu.activate(input);
                }, 0.22);
            }
            break;
    }

    if (screenTransition.alpha > 0.001) {
        renderer.drawScreenTransitionOverlay(screenTransition.alpha);
    }

    requestAnimationFrame(gameLoop);
}
requestAnimationFrame(gameLoop);

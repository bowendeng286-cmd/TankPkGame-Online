// ===== 国际化 =====
const I18N_LANGS = ['zh', 'en'];

const I18N_DICT = {
    // 菜单标题
    title:        { zh: '坦克大战', en: 'TANK TROUBLE' },
    subtitle:     { zh: 'H5 网页版', en: 'H5 Edition' },
    chooseMode:   { zh: '请选择模式', en: 'Choose Mode' },
    localMode:    { zh: '本地模式', en: 'Local Mode' },
    onlineMode:   { zh: '联机模式', en: 'Online Mode' },
    localModeSubtitle: { zh: '当前功能为本地玩法', en: 'Current features are local play' },
    onlineModeSubtitle: { zh: 'WebSocket 联机与房间匹配', en: 'WebSocket matchmaking and rooms' },

    // 菜单选项标签
    mode:         { zh: '模式', en: 'Mode' },
    winScore:     { zh: '胜利分数', en: 'Win Score' },
    aiDifficulty: { zh: 'AI 难度', en: 'AI Difficulty' },
    startGame:    { zh: '[ 开始游戏 ]', en: '[ START GAME ]' },
    settings:     { zh: '[ 设  置 ]', en: '[ SETTINGS ]' },
    backToModeSelect: { zh: '[ 返回模式选择 ]', en: '[ BACK TO MODE SELECT ]' },
    randomMatch:  { zh: '[ 随机匹配 ]', en: '[ QUICK MATCH ]' },
    createRoom:   { zh: '[ 创建房间 ]', en: '[ CREATE ROOM ]' },
    joinRoom:     { zh: '[ 加入房间 ]', en: '[ JOIN ROOM ]' },
    roomCode:     { zh: '房间码', en: 'Room Code' },
    roomPlayers:  { zh: '房间人数', en: 'Players' },
    roomMaxPlayers: { zh: '玩家数量', en: 'Max Players' },
    roomMapRange: { zh: '地图范围', en: 'Map Range' },
    roomWaiting:  { zh: '等待玩家加入', en: 'Waiting for players' },
    roomReady:    { zh: '准备', en: 'Ready' },
    roomUnready:  { zh: '取消准备', en: 'Unready' },
    roomStart:    { zh: '开始游戏', en: 'Start Match' },
    roomLeave:    { zh: '离开房间', en: 'Leave Room' },
    connecting:   { zh: '正在连接服务器…', en: 'Connecting to server...' },
    connectionError: { zh: '连接失败', en: 'Connection failed' },
    joinPrompt:   { zh: '请输入房间码', en: 'Enter room code' },
    serverUrl:    { zh: '服务器地址', en: 'Server URL' },
    matchmaking:  { zh: '正在匹配玩家…', en: 'Finding a match...' },
    lobbyTitle:   { zh: '联机房间', en: 'Online Room' },
    lobbySubtitle:{ zh: '通过 WebSocket 同步对局状态', en: 'Match state is synced over WebSocket' },
    customRoomTitle: { zh: '自定义房间', en: 'Custom Room' },
    customRoomSubtitle: { zh: '设置人数与地图随机范围', en: 'Set player count and map range' },
    roomCodeHint: { zh: '把房间码发给好友加入', en: 'Share this code with friends' },

    // 模式名称
    '1pvai':      { zh: '1人 vs AI', en: '1 Player vs AI' },
    '2p':         { zh: '2人对战', en: '2 Players' },
    '2pvai':      { zh: '2人 + AI', en: '2 Players + AI' },
    '3p':         { zh: '3人对战', en: '3 Players' },
    '1pv2ai':     { zh: '1人 vs 2AI', en: '1 Player vs 2 AI' },

    // 难度
    easy:         { zh: '简单', en: 'EASY' },
    medium:       { zh: '中等', en: 'MEDIUM' },
    hard:         { zh: '困难', en: 'HARD' },

    // 操作提示
    controls:     { zh: 'P1: 方向键+M  |  P2: WASD+空格  |  P3: 鼠标', en: 'P1: Arrow Keys + M  |  P2: WASD + Space  |  P3: Mouse' },
    singleControlsArrows: { zh: '单人: 方向键+M', en: 'Single: Arrow Keys + M' },
    singleControlsWasd: { zh: '单人: WASD+空格', en: 'Single: WASD + Space' },
    singleControlsMouse: { zh: '单人: 鼠标 + 左键开火', en: 'Single: Mouse + Left Click Fire' },
    navHint:      { zh: '↑↓ 选择  |  ←→ 切换  |  回车确认', en: '↑↓ Navigate  |  ←→ Change  |  Enter Start' },
    touchHint:    { zh: '点击卡片左右区域切换，点击按钮继续', en: 'Tap card edges to switch, then tap a button below' },

    // 设置页面
    settingsTitle:{ zh: '设  置', en: 'SETTINGS' },
    settingsSubtitle: { zh: '语言、主题与控制方式', en: 'Language, theme and controls' },
    language:     { zh: '语言', en: 'Language' },
    langName:     { zh: '中文', en: 'English' },
    theme:        { zh: '主题', en: 'Theme' },
    themeLight:   { zh: '亮色模式', en: 'Light Mode' },
    themeDark:    { zh: '深色模式', en: 'Dark Mode' },
    singlePlayerControl: { zh: '单人模式操控', en: 'Single Player Controls' },
    mapSize:      { zh: '地图大小', en: 'Map Size' },
    mapSizeSubtitle: { zh: '设置随机地图宽高范围', en: 'Set random map width and height ranges' },
    mapSizeHint:  { zh: '左右调整数值，返回保存并生效', en: 'Adjust values, then go back to save' },
    mapSizeMinCols: { zh: '最小宽度', en: 'Min Width' },
    mapSizeMinRows: { zh: '最小高度', en: 'Min Height' },
    mapSizeMaxCols: { zh: '最大宽度', en: 'Max Width' },
    mapSizeMaxRows: { zh: '最大高度', en: 'Max Height' },
    mapSizeValueSuffix: { zh: '格', en: ' cells' },
    keyboard_arrows: { zh: '方向键 + M', en: 'Arrow Keys + M' },
    keyboard_wasd: { zh: 'WASD + 空格', en: 'WASD + Space' },
    mouse:        { zh: '鼠标', en: 'Mouse' },
    controlsConfig: { zh: '控制器设置', en: 'Controls Config' },
    switchToDesktopUi: { zh: '切换到电脑界面', en: 'Switch to Desktop UI' },
    switchToTouchUi: { zh: '切换到手机操作界面', en: 'Switch to Touch UI' },
    switchToDesktopUiHint: { zh: '桌面菜单与键鼠操作', en: 'Desktop menu and keyboard/mouse' },
    switchToTouchUiHint: { zh: '触摸菜单与虚拟按键', en: 'Touch menu and virtual controls' },
    back:         { zh: '[ 返  回 ]', en: '[ BACK ]' },

    // 控制器配置
    controlsTitle: { zh: '控制器设置', en: 'CONTROLS CONFIG' },
    controlsSubtitle: { zh: '直接在屏幕上调整触摸控制器', en: 'Adjust touch controls directly on the screen' },
    singleMode:   { zh: '单人模式', en: 'Single Player' },
    dualMode:     { zh: '双人模式', en: 'Dual Player' },
    player1:      { zh: '玩家1', en: 'Player 1' },
    player2:      { zh: '玩家2', en: 'Player 2' },
    dragHint:     { zh: '长按拖动调整位置', en: 'Long press to drag' },
    tapHint:      { zh: '点击显示参数设置', en: 'Tap to adjust params' },
    tapToOpenPanel: { zh: '点击控制器打开参数面板', en: 'Tap controller to open panel' },
    longPressToDrag: { zh: '长按300ms后拖动移动', en: 'Long press 300ms to drag' },
    dragToMove:   { zh: '拖动调整控制器位置', en: 'Drag to adjust position' },
    joystickSize: { zh: '摇杆大小', en: 'Joystick Size' },
    deadZone:     { zh: '死区范围', en: 'Dead Zone' },
    buttonSize:   { zh: '按钮大小', en: 'Button Size' },
    resetDefault: { zh: '重置', en: 'RESET' },
    save:         { zh: '保存', en: 'SAVE' },
    cancel:       { zh: '取消', en: 'CANCEL' },
    confirm:      { zh: '确定', en: 'CONFIRM' },

    // 游戏内消息
    scores:       { zh: '得分！', en: 'scores!' },
    draw:         { zh: '平局！', en: 'Draw!' },
    winsGame:     { zh: '赢得比赛！', en: 'WINS THE GAME!' },
    pressEnter:   { zh: '按 回车键 继续', en: 'Press Enter to continue' },
    tapToContinue:{ zh: '请点击屏幕继续', en: 'Tap to continue' },
    ai:           { zh: 'AI', en: 'AI' },
    laser:        { zh: '激光', en: 'LASER' },
    laserReady:   { zh: 'LASER', en: 'LASER' },
};

const I18n = {
    lang: 'zh',

    init() {
        const saved = localStorage.getItem('tankgame_lang');
        if (saved && I18N_LANGS.indexOf(saved) !== -1) {
            this.lang = saved;
        }
    },

    setLang(lang) {
        this.lang = lang;
        localStorage.setItem('tankgame_lang', lang);
    },

    nextLang() {
        const idx = (I18N_LANGS.indexOf(this.lang) + 1) % I18N_LANGS.length;
        this.setLang(I18N_LANGS[idx]);
    },

    prevLang() {
        const idx = (I18N_LANGS.indexOf(this.lang) - 1 + I18N_LANGS.length) % I18N_LANGS.length;
        this.setLang(I18N_LANGS[idx]);
    }
};

function t(key) {
    const entry = I18N_DICT[key];
    if (!entry) return key;
    return entry[I18n.lang] || entry['en'] || key;
}

I18n.init();

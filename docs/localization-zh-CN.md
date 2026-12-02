# Heaven’s Feel Simulator 简体中文本地化报告

首次访问默认显示简体中文。已有英语、日语或韩语偏好的浏览器会沿用上次的选择。以下统计记录简中本地化提交 `a0d52d9` 相对于上游 `3382b753` 的验收结果。后续加入的自设从者和阵容修改器另有[使用说明](../README.md#加入自设从者)。[上游基线](https://github.com/minhyungk/Heaven-s-Feel-Simulator/tree/3382b7533f5f268918fa68fc10b9fc37eb83942f)

## A. 翻译覆盖

| 模块 | 中文内容 |
| --- | --- |
| 首页、召唤与阵容 | 入口、语言选择、八段召唤咏唱、召唤动画、额外职阶乱入、触媒搜索、职阶筛选、指定召唤、两套预设阵容及空状态 |
| 从者卡与规则 | 452 个从者编号的显示资料。涵盖 14 个职阶、六项参数、宝具名称与读音、类型、说明、等级、职阶技能及固有技能。共核对 2,520 个技能条目，包含不同从者共有的技能 |
| 自动推演 | 胜率和规则提示、每夜行动、交战结果、技能发动、平局、退场、胜负结算、许愿、图片保存和社交分享文案 |
| 手动战斗 | 冬木市九个地图地点、移动、侦察、遭遇与撤退、令咒、宝具与特攻、令咒反制、同盟与背叛、好感度、魔力供给、敌方行动、夜间战报和观战结算 |
| 战斗叙事 | 227 个交战、探索等叙事变体，53 个魔力供给变体。139 条从者关系记录中共有 423 条专属对白及事件描述。原作有一组编号重复，沿用原有覆盖顺序 |
| 从者发言 | 核对召唤、开战、宝具、战斗不能与胜利五类台词，共 4,769 个抽取位置。19 条含整句外语或外语口号的台词补上了中文释义 |
| 排行、辅助信息与文档 | 三类排行、历史记录的从者名、加载与无数据提示、输入框提示、关闭及移除按钮的读屏名称、页面标题、中文 README、许可证参考译文 |

通用、模拟、手动战斗、咏唱四个 i18next 命名空间分别有 106、8、161、8 个词条，共 283 个。另有 26 个过去写在组件内的短句，集中在 `src/i18n/uiText.ts`。452 个编号是原始资料的收录量，可召唤的阵容另按原有的活动与职阶规则筛选。

原快照中，152 号所罗门没有语音条目，另有三个召唤位置只有游戏图片标记。游戏抽到这些位置时沿用原有的空结果。七骑缺少同期国服资料的从者已有社区译名与补译，下表标明了后续复核项。全部原文、译名依据、别称及版本详见[从者数据说明](servant-data-zh-CN.md)。

三份原始从者快照中的职阶技能与固有技能都只有名称，`SkillEntry.detail` 全部为空。简中翻译了这些名称、原有的技能规则提示与发动效果。452 条从者资料和 452 条宝具效果说明均有中文正文。

## 术语与角色口吻

基础用词参照《Fate/stay night REMASTERED》简中发行页与《命运－冠位指定》国服。具体从者、技能和宝具依据国服游戏文本按编号对齐，存在地区版本差异时查照日服原条目与中文资料。源自本模拟器的原创对白依照原句中的称呼、身份、关系和情绪译写。[TYPE-MOON 游戏简中发行页](https://store.steampowered.com/app/2396980/Fatestay_night_REMASTERED/?l=schinese) · [国服发行页](https://www.biligame.com/detail/?id=49) · [从者资料来源与版本](servant-data-zh-CN.md)

| 术语 | 简体中文 | 术语 | 简体中文 |
| --- | --- | --- | --- |
| Holy Grail War | 圣杯战争 | Master / Servant | 御主 / 从者 |
| Command Spell / Command Seal | 令咒（量词用「划」） | Noble Phantasm | 宝具 |
| True Name | 真名 | Class | 职阶 |
| Mana | 魔力 | Magic Circuit | 魔术回路 |
| Reality Marble | 固有结界 | Summoning | 召唤 |
| Catalyst Summon | 触媒召唤 | Parameter / Rank | 参数 / 等级 |
| Strength / Endurance / Agility | 筋力 / 耐久 / 敏捷 | Luck | 幸运 |
| Magic Resistance / Presence Concealment | 对魔力 / 气息遮断 | Territory Creation / Item Construction | 阵地建造 / 道具作成 |
| Independent Action / Riding | 单独行动 / 骑乘 | Fuyuki / Ryūdō Temple | 冬木市 / 柳洞寺 |

| 职阶 | 中文 | 职阶 | 中文 |
| --- | --- | --- | --- |
| Saber | 剑士 | Ruler | 裁定者 |
| Archer | 弓兵 | Avenger | 复仇者 |
| Lancer | 枪兵 | MoonCancer | 月之癌 |
| Rider | 骑兵 | AlterEgo | 他人格 |
| Caster | 魔术师 | Foreigner | 降临者 |
| Assassin | 暗匿者 | Pretender | 身披角色者 |
| Berserker | 狂战士 | Shielder | 盾兵 |

界面按表显示职阶。角色当面称呼对方时，部分对白保留「Saber」「Archer」等原作称呼。玛修称呼御主为「前辈」，吉尔伽美什自称「本王」，尼禄自称「余」。库·丘林的挑衅用直接的口语，阿尔托莉雅论及骑士之道时措辞克制。规则和战报直接交代行动者、条件、效果及结果，正式咏唱保留仪式语气。已核实的宝具沿用对应版本的中文正名，例如「誓约胜利之剑」与「穿刺死棘之枪」，卡上的外文读音另栏显示。[国服从者数据](https://api.atlasacademy.io/export/CN/nice_servant_lore.json)

## B. 工程修改

项目沿用 React 19、TypeScript、Vite 6、Tailwind CSS 4 和 i18next。简中数据随仓库发布，运行时直接按从者编号和叙事模板位置取译文。无需新增 npm 依赖，`package-lock.json` 保持原版。

| 位置 | 修改或新增文件、职责 |
| --- | --- |
| 根目录与文档 | `index.html`、`README.md`、`README.ko.md`、`docs/localization-zh-CN.md`、`docs/servant-data-zh-CN.md`、`docs/MIT-zh-CN.md`、`package.json`。加入中文说明、原版说明入口及测试命令 |
| 语言配置 | `src/i18n/index.ts`、`display.ts`、`uiText.ts`、`skillKeys.ts`、`locales/zh-CN/{common,incantation,simulation,trpg}.json`。既有 `locales/{en,ja,ko}/trpg.json` 各补上此前画面已经引用的四个主动技能效果与一个结算词条 |
| 从者、语音与关系 | `src/data/{servants-zh-CN.json,dialogues-zh-CN.json,affinity-zh-CN.json,zhServants.ts,servantDialogues.ts,affinityDialogues.ts}`、`src/contexts/{ServantDataContext.tsx,originalServant.ts}`。简中搜索同时接受卡面姓名和地区别称，确认召唤后把原始从者对象交回游戏 |
| 战况文字 | `src/data/{classVocabulary.ts,narrativeTemplates.ts,narrativeTemplates.zh-CN.ts}`、`src/engine/{affection.ts,displayText.ts,manaSupply.ts,manaSupply.zh-CN.ts,map.ts,narrativeFormatter.ts,narrativeGenerator.ts,trpgLoop.ts,trpgNarrativeText.ts}`。插入从者、职阶、特性、行动、地点、技能和宝具时按当前语种显示，历史供魔和夜间通知可找回选中的同一段译文 |
| 战争入口 | `src/hooks/{useGrailWar.ts,useTRPGGame.ts}`、`src/simulation/warEngine.ts`。抽取和对战使用原始卡池与技能数据。召唤时记下技能的源语种，切换显示语言时同一场战争沿用该字典 |
| 通用界面 | `src/App.tsx`、`src/index.css`、`src/components/{CatalystModal,DesignatedSummonModal,GachaAnimation,LanguageSwitcher,RankingPage,ServantCard,StartScreen,WarDashboard,WarSimulation}.tsx` |
| 手动战斗界面 | `src/components/trpg/{AffectionBar,CombatResult,EncounterDecision,MapTile,MobileTabLayout,MovementSelection,SurvivorsPanel,TRPGActionPanel,TRPGGame,TRPGHeader,TRPGLogPanel,TRPGMap}.tsx`、`src/components/simulation/TypewriterLog.tsx` |
| 数据重建与测试 | `scripts/build-servants-zh-CN.mjs`、`scripts/servants-zh-CN-overrides.json`、`scripts/check-localization.mjs`、`scripts/check-war-locale.mjs` |

中文界面沿用原有的界面结构与 Tailwind 间距，字体回退增加常见的简体中文黑体和宋体。窄屏允许长名字、卡片标题和日志换行，语言选择与页脚进入文档流，给手动战斗底部页签留出空间。输入法组字期间，回车不会误确认召唤。

排行榜显示时按从者编号解析中文名。旧排行记录的编号为空时，用原始姓名及职阶查找。写入 `war_results` 时仍传原始从者编号、姓名和职阶。Supabase 表、RPC、请求字段以及游戏参数均沿用上游定义。

## C. 验收

| 检查 | 结果 |
| --- | --- |
| 安装 | `npm ci` 使用项目锁文件完成安装 |
| ESLint | `npm run lint` 未通过。上游基线在 9 个文件中有 23 个错误，本次有 22 个，均可对应到原有文件和规则。涉及渲染时使用随机数、读取 ref、effect 内更新状态、混合导出、无用转义、未使用变量及 `prefer-const` |
| 类型 | `node node_modules/typescript/bin/tsc -b --force` 通过 |
| 词条与数据 | `npm test` 通过。四种语言的键集合一致。检验简中插值的名称与重复次数、组件标签的配对和嵌套、从者 ID 集合、数据长度、语音位置，以及叙事与关系池的分支、变体和占位符 |
| 模拟回归 | 以 `3382b753` 的源码做独立参照，十组固定种子逐步核对自动与手动战斗。共覆盖 62 个自动回合、63 次交战、573 次手动操作。430 次自动、1,152 次手动随机取值的顺序和对应战果一致。另测 135 个叙事分支、30 种日志和 16 种技能效果的显示参数 |
| 进行中切换中文 | 在已记录的 23 条夜间状态、17 条供魔日志、17 次当前供魔结果、45 次好感提示及 3 次拒令中复核译文与同一变体的对应关系。显示转换额外消耗的随机数为 0 |
| 生产构建 | `npm run build` 通过。主 JavaScript 包 gzip 后约 879 kB，上游基线约 545 kB。两次构建均有 Vite 的 500 kB 分块体积提示，部署时需提供项目所用的 Supabase 公开配置 |
| 桌面 | Windows Chrome，1366 × 900，走通 13 个界面状态。覆盖语言记忆、三类排行（含旧活动从者）、搜索和预设、翻卡显示宝具、重新召唤、查看资料与胜率、逐夜推进、胜败结算、许愿、返回阵容。成功导出 PNG，并触发图片生成失败提示及 Instagram 保存后提示 |
| 手机尺寸 | 同一浏览器以触控模拟 390 × 844 和 320 × 700。验证长名与别称搜索、职阶筛选、预设的移除与恢复、卡面展开、地图移动、战报换行、页签切换和返回阵容。另以 320 px 检查徐福宝具的长罗马字读音，召唤与资料两处均完整显示。逐屏检查了实际字形、按钮命中和横向滚动 |

上游没有独立的测试命令。现可用 `npm test` 复核运行时中、韩、日显示以及一场战争中切换语言时的游戏状态。如需以独立上游版本为参照，给 `node scripts/check-war-locale.mjs` 传入已安装依赖的上游源码目录。

浏览器检查使用本机生产构建。排行读取与结算写入经本地 Supabase 模拟响应核对，包含旧数据回退和原始请求字段。社交分享核对导出的 PNG 与分享参数。扫描 JSX 正文和静态辅助标签的外文直写项只发现两处「GitHub」署名。角色资料与宝具说明逐条扫描，无韩文、假名或裸数据标记。线上数据库、社交平台的实际发布、实体手机及 iOS Safari 未做端到端验收。

手动模式中，历史日志、好感、拒令和供魔通知在切换语言时即时更新。已开始播放的一段随机旁白会按起播时的语言播完，下一段使用新语言。适用场景包括召唤、遭遇、交战、撤退、令咒反制、退场与背叛。实测在韩文遭遇段中切换简中后，原段保持已选句，点「迎战」进入交战段即出现中文。首次以简中开局的玩家从第一段起即看到中文。

## D. 待国服资料复核的专名及原作差异

| 原文 | 当前展示 | 依据或后续复核点 |
| --- | --- | --- |
| ソロモン（Pretender） / ロード・ログレス | 所罗门 / 领主洛格雷斯 | 编号 459、461，社区条目与日服数据 |
| 花咲翁 / 蛇女房 | 花咲翁 / 蛇女房 | 编号 462、463，沿用已收录的人名 |
| フローラ / デメテル / ジャック・ド・モレー（Saber） | 芙萝拉 / 得墨忒耳 / 雅克·德·莫莱 | 编号 464–466，社区条目与日服数据 |
| Meltryllis、Passionlip、BB、Kingprotea、Archetype：Earth、Kazuradrop、Phantasmoon | 使用列出的拼写 | 涉及 9 个从者编号。另有 4 个宝具和 14 项技能保留来源的字母拼写，逐项清单见下方链接 |
| Gáe Bolg | 迪尔姆德与吉尔伽美什的专属对白中保留原称 | 上游把它与迪尔姆德的红枪并列，和其资料中的「破魔的红蔷薇」「必灭的黄蔷薇」有出入。关系对白沿用上游所指 |
| 잔 다르크 | 贞德 | 魔力供给原文提到贞德，却绑定了 66 号「安妮·伯妮＆玛莉·瑞德」。本版翻译所给文本，角色编号和触发条件沿用上游 |
| 召唤誓词第六句 | 吾乃施行世间一切恶行之人。 | 韩、日原文均写施行恶行，上游英语此处写击败邪恶。简中采用与韩、日原文一致的含义 |

七骑社区译名均有逐条来源。国服不同阶段采用过别称的 23 个编号另列双名对照。选择召唤池内的从者时，可用任一名称搜索。[从者数据、原文与译名对照](servant-data-zh-CN.md)

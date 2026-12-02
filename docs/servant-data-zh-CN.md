# 简体中文从者资料与语音

## 来源与范围

从者资料以仓库原有的韩文快照为准，再按从者编号补齐日文快照独有的记录。中文表覆盖 452 个编号，普通池和触媒补充池仍在原始数据上过滤。翻译表只保存显示文字，职阶标识、参数、宝具等级、技能数组顺序、图片地址和机械判定从原对象读取。

- 已收录从者的个人资料及可对齐的技能、宝具和字幕来自 Atlas Academy 的国服游戏数据。按原快照匹配技能 ID、宝具 ID 和语音 ID。所用数据版本为 CN `6382b2`、KR `2e5ccb`、JP `5dd0e5`。 [Atlas Academy API](https://api.atlasacademy.io/docs) · [国服从者资料](https://api.atlasacademy.io/export/CN/nice_servant_lore.json)
- 从者沿用已确认的官方常用译名。国服快照显示别称时，按下表沿用原快照角色的通行中文名。用 Chaldea 简中映射核对对应关系，并补齐日服条目的技能名和宝具名。 [Chaldea 映射 `2b98e17`](https://github.com/chaldea-center/chaldea-data/tree/2b98e170ef2305d01aa2ae00702b7f1ce8e0ea68/mappings)
- 截至上述数据版本，国服缺少 459、461–466。其资料采用 Mooncell 的简中条目，宝具效果和召唤台词依据日服对应版本译写。 [Mooncell 英灵图鉴](https://fgo.wiki/w/英灵图鉴/数据) · [Atlas Academy 日服从者资料](https://api.atlasacademy.io/export/JP/nice_servant_lore.json)

## 日服补充条目的社区译名

| 编号 | 原日文名 | 应用采用的中文名 | 对应资料 |
| --- | --- | --- | --- |
| 459 | ソロモン | 所罗门 | [所罗门（Pretender）](https://fgo.wiki/w/所罗门%28Pretender%29) |
| 461 | ロード・ログレス | 领主洛格雷斯 | [领主洛格雷斯](https://fgo.wiki/w/领主洛格雷斯) |
| 462 | 花咲翁 | 花咲翁 | [花咲翁](https://fgo.wiki/w/花咲翁) |
| 463 | 蛇女房 | 蛇女房 | [蛇女房](https://fgo.wiki/w/蛇女房) |
| 464 | フローラ | 芙萝拉 | [芙萝拉](https://fgo.wiki/w/芙萝拉) |
| 465 | デメテル | 得墨忒耳 | [得墨忒耳](https://fgo.wiki/w/得墨忒耳) |
| 466 | ジャック・ド・モレー | 雅克·德·莫莱 | [雅克·德·莫莱（Saber）](https://fgo.wiki/w/雅克·德·莫莱%28Saber%29) |

## 国服快照显示名与应用名的差异

下表按相同从者编号对照。国服显示名取自 Atlas Academy 的 CN `6382b2`，应用名对应原快照的角色称谓。其中「爱迪·萨奇」与「爱德华·蒂奇」对应同一位黑胡子，「莱妮丝」为拟似从者的凭依之躯。 [Atlas Academy 国服从者资料](https://api.atlasacademy.io/export/CN/nice_servant_lore.json) · [Chaldea 从者名称映射](https://github.com/chaldea-center/chaldea-data/blob/2b98e170ef2305d01aa2ae00702b7f1ce8e0ea68/mappings/svt_names.json) · [爱德华·蒂奇](https://fgo.wiki/w/蒂奇) · [司马懿〔莱妮丝〕](https://fgo.wiki/w/司马懿)

<!-- cn-name-aliases:start -->

| 编号 | 国服快照显示名 | 应用沿用的角色名 |
| --- | --- | --- |
| 23 | 歌果 | 美杜莎 |
| 25 | 爱迪·萨奇 | 爱德华·蒂奇 |
| 42 | 匕见 | 荆轲 |
| 49 | 虎狼 | 吕布奉先 |
| 75 | 雾都弃子 | 开膛手杰克 |
| 113 | 西行者 | 玄奘三藏 |
| 167 | 瞑生院祈荒 | 杀生院祈荒 |
| 170 | 周照 | 武则天 |
| 193 | 莲偶 | 哪吒 |
| 226 | 重瞳 | 项羽 |
| 228 | 忠贞 | 秦良玉 |
| 229 | 祖政 | 始皇帝 |
| 230 | 雏罂 | 虞美人 |
| 231 | 丹驹 | 赤兔马 |
| 241 | 莱妮丝 | 司马懿〔莱妮丝〕 |
| 275 | 琰女 | 杨贵妃 |
| 285 | 瞑生院祈荒 | 杀生院祈荒 |
| 288 | 雏罂 | 虞美人 |
| 352 | 方巿 | 徐福 |
| 358 | 周照 | 武则天 |
| 365 | 吾绰 | 呼延灼 |
| 420 | 方巿 | 徐福 |
| 447 | 吾绰 | 呼延灼 |

<!-- cn-name-aliases:end -->

在简体中文下，触媒召唤与指定召唤都支持按卡面名和国服别称搜索。例如输入「雾都弃子」或「开膛手杰克」，都能找到卡面显示为「开膛手杰克」的 75 号从者。部分国服资料和台词照原文保留别称。上表与搜索数据由同一份国服快照生成。

## 保留的拉丁字母拼写

下表列出名称含拉丁字母且无需汉字拼写的 4 个宝具和 14 个技能条目。字母、全角形式、分隔符与技能等级均按来源保留。含汉字的名称也保留来源中的 `XEX`、`MILIMILI`、`VR`、`DRIVE` 等专名。宝具读音另存于 `ruby`，其中 432 条包含拉丁字母。 [Atlas Academy 国服从者资料](https://api.atlasacademy.io/export/CN/nice_servant_lore.json) · [Chaldea 映射 `2b98e17`](https://github.com/chaldea-center/chaldea-data/tree/2b98e170ef2305d01aa2ae00702b7f1ce8e0ea68/mappings)

| 从者编号 | 位置 | 拼写 |
| --- | --- | --- |
| 103 | 宝具 | `W·F·D` |
| 166、220 | 宝具 | `C.C.C.` |
| 421 | 宝具 | `Ｇ.Ｇ.Ｇ.` |
| 167、334、459 | 职阶技能 | `Nega Saver A`、`Nega Self C`、`Nega Summon -` |
| 132 | 固有技能 | `Rodeo Flip A+` |
| 180 | 固有技能 | `NYARF！ B` |
| 263 | 固有技能 | `Mistress C EX` |
| 266 | 固有技能 | `Melt Envy EX` |
| 351 | 固有技能 | `Funny Vamp EX` |
| 359、360、361 | 固有技能 | `SMG／SAM66 B` |
| 389 | 固有技能 | `ＶＶＶ A` |
| 431 | 固有技能 | `Red Star Vamp EX`、`Blue Glass Moon EX` |

19 条语音补齐了简中释义，包括 5 条原本完全使用外语的台词。卫宫与卫宫〔Alter〕的宝具咏唱保留原句和中文释义，原宝具读音栏照旧。补译按从者编号、语音类别和索引写入 `scripts/servants-zh-CN-overrides.json`，生成时保留原声部和语音顺序。 [卫宫资料](https://fgo.wiki/w/卫宫) · [卫宫〔Alter〕资料](https://fgo.wiki/w/卫宫〔Alter〕)

## 待核实与保留项

- 163 `Meltryllis`、164 和 445 `Passionlip`、166 和 220 `BB`、238 `Kingprotea`、351 `Archetype：Earth`、426 `Kazuradrop`、431 `Phantasmoon` 沿用来源中的拉丁字母写法。宝具注音沿用来源中的原文发音或外文写法。
- 459、461–466 的社区译名与本地补译可在对应的国服数据发布后复核。其余补译集中在 `scripts/servants-zh-CN-overrides.json`，含国服字幕留空的拟声、原快照中的独立宝具语音片段，以及版本间术语或效果用语有差异的条目。语音中真名保密与公开后的两种说法按原有顺序保留。
- 原语音快照的五类可抽取槽共 4,769 个，包括三个只有游戏图片标记的召唤槽，继续抽中时返回空。152 号所罗门没有原始语音条目。分项槽数为召唤 489、战斗开始 1,180、宝具咏唱 931、战斗不能 1,062、胜利 1,107。

## 重建数据

在仓库外下载 Atlas Academy 的 `CN/KR/JP` 三个 `nice_servant_lore.json` 分别保存为 `CN.json`、`KR.json` 和 `JP.json`。将上面 Chaldea 映射中的 `svt_names.json`、`skill_names.json`、`td_names.json`、`td_ruby.json`、`td_types.json` 和 `td_detail.json` 保存到同一目录。运行 `node scripts/build-servants-zh-CN.mjs <数据目录>`。生成器用快照原文或已核对的 ID 锁定可用版本，并在资料或语音无法匹配时报告条目。新数据版本需复核这些差异后再更新仓库内的简中表。

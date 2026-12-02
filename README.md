# 圣杯战争模拟器 · Heaven's Feel Simulator

在冬木市召唤从者，争夺圣杯。你可以旁观七骑从者的自动推演，也可以亲自担任御主，决定每一夜的行动。首次打开使用简体中文。桌面左下角或手机页面底部可以切换语言，浏览器会记住选择。

[原项目在线版](https://holy-grail-war-simulator.vercel.app/) · [한국어 / 原版说明](README.ko.md) · [简中术语与译文说明](docs/localization-zh-CN.md)

## 玩法

- **随机召唤**从七个基本职阶各抽取一骑。召唤有 15% 的概率出现额外职阶乱入，替换原阵容中的一骑。
- **触媒召唤**可以指定自己希望召唤的从者。**指定召唤**可以编排双方阵容，也可以载入第四次或第五次圣杯战争的预设阵容。
- **自动推演**中，从者每夜选择狩猎、警戒或隐匿。交战按参数和 Elo 公式估算胜率，并考虑奇袭、对魔力等技能，也可能以平局收场。从第七天起，存活的从者会被迫出战。
- **手动战斗**中，你可以在冬木市地图上移动、侦察并向从者下达指令。令咒、信赖关系和魔力供给会影响战局。战斗记录会呈现技能、宝具和相遇从者之间的对话。
- **战果与分享**包括从者参数、预计胜率、战争记录和最终胜者。结算画面可以保存为图片，也可以分享到 X 或 Instagram。

## 本地运行

建议使用 Node.js 22 或更高版本及 npm。先安装锁文件指定的依赖。

```sh
npm ci
```

在仓库根目录创建 `.env.local`，填入所使用的 Supabase 项目地址和浏览器端公开密钥。排行榜与战果记录沿用原项目的 `war_results` 表及三个排行 RPC。

```dotenv
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-public-anon-key
```

```sh
npm run dev
```

在浏览器打开终端显示的地址，默认是 [本地开发页面](http://localhost:5173/)。

## 构建与检查

```sh
npm run lint
npm test
npm run build
npm run preview
```

`npm test` 检查词条、插值、从者和台词，并用固定种子对照自动与手动战斗。`npm run build` 先执行 TypeScript 项目检查，再由 Vite 生成可部署的 `dist/` 静态文件。

手动战斗模式的创意与设计得到了 WinVaration 的贡献。欢迎通过 Issue 反馈问题，也欢迎提交 Pull Request。Fate 系列与相关素材的权利归 TYPE-MOON / FGO PROJECT 所有。项目代码许可见 [MIT 许可证原文](LICENSE) 与[简体中文译文](docs/MIT-zh-CN.md)。

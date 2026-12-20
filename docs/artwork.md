# 工具封面与角色素材

工具封面随应用提供，角色图片按需下载。公开可访问不代表可以自由再分发，正式发布前需确认各来源的使用条款。未匹配的抽卡记录保留文字显示。

## 工具封面

| 文件 | 来源 |
| --- | --- |
| `src/assets/tools/miliastra.webp` | [《原神》千星奇域官方宣传片 Of Dreams and Inspiration](https://www.youtube.com/watch?v=5EPGGK1bG4E) 的[封面](https://i.ytimg.com/vi/5EPGGK1bG4E/maxresdefault.jpg) |
| `src/assets/tools/silver.webp` | [《白银之城》国服官网](https://www.silverpalace.cn/zh-cn/entrance) 的[分享图](https://fcupload.happyelements.com/uploads/file/20261212/384ae5445bf76e532dad6fea9fcc9b8c.jpg) |

两张图均为 1152 × 648 WebP。用户在游戏库设置的自定义海报优先。

## 角色与武器素材

[NekoGame-Art](https://github.com/Summer-Neko/NekoGame-Art) 每天汇总公开来源的多语言别名、图片编号和横幅取景参数。应用内置一份离线索引，按游戏优先精确匹配，再尝试忽略空格、大小写和部分标点。结果不唯一时不猜测。列表会按需加载角色与武器图标，包括音擎、光锥和动机。五款游戏的月份横幅优先加载独立角色立绘，失败时回退到头像。星铁光锥的横幅单独按需缓存 StarRailRes 的 light_cone_portrait 原图，未获取到时使用图标。星铁使用 character_preview 半身立绘，绝区零使用 IconRole 全身立绘，白银之城使用 TransparentIllustration。三者的横幅读取 focus 中的 p_角色编号，头像回退仍使用原编号。取景参数依次为横向中心百分比、纵向中心百分比、渲染高度（像素）。

| 游戏 | 角色目录与图片来源 |
| --- | --- |
| 原神、绝区零 | [EnkaNetwork](https://github.com/EnkaNetwork/API-docs/tree/master/store) 多语言名称与图像编号，Nanoka 静态图片 |
| 崩坏：星穹铁道 | [StarRailRes](https://github.com/Mar-7th/StarRailRes) 多语言角色目录和图片 |
| 鸣潮 | [WuwaMetric](https://github.com/WuwaMetric/WuwaMetric-Data) 多语言目录和 [Encore](https://encore.moe/) 头像与立绘 |
| 白银之城 | [SilverPalaceWiki](https://sp.csxylic.com/characters/) 多语言名称、称号、立绘与头像 |

主进程按游戏请求公开目录，首次批量下载会按游戏获取 [Release 素材包](https://github.com/Summer-Neko/NekoGame-Art/releases)，校验压缩包和单图的 SHA-256 后写入缓存。已有缓存时仅从原图源补齐新增、缺失或校验不通过的文件。整包失败时也会切换到原图源。顶部进度面板提供每项的下载和校验状态。

在本机匹配名称，按需下载时只请求对应资源编号。上游可见请求的 IP 和资源路径。不会发送账号、UID、抽数、抽卡时间或游戏登录信息。角色目录按需每 24 小时检查一次，图片长期保留在数据目录。首次引导中选择提前下载后，每天启动时检查一次增量更新。各游戏的抽卡设置也可以手动补齐。GitHub 原始文件请求失败时尝试 jsDelivr，其他来源按表中地址请求。断网时优先使用旧缓存，未匹配的记录保持文字显示。缓存位于当前应用数据目录的 `cache/gacha-art`，关闭应用后可删除此子目录重建。

新增来源请同步检查 `src/app/gameTools/artSources.js`、`src/js/gameTools/gachaArt.js` 和 `test/gachaArt.test.js`。仅允许预先定义的资源地址和编号形式，先抽检公开目录与图片，再接入客户端。上游更新速度、角色名与语言差异均可能影响匹配。

## 《绝区零》本地设计样例

角色美术来自《绝区零》。[EnkaNetwork 角色索引](https://github.com/EnkaNetwork/API-docs/blob/master/store/zzz/avatars.json) 用于核对角色和图片编号，图片取自 Nanoka 公开静态资源，现用 IconRoleCrop 系列头像，命名参照 [hakushin-py 的角色模型](https://github.com/seriaati/hakushin-py/blob/main/hakushin/models/zzz/character.py)。

| 角色 | 角色 ID | 文件名前缀 | 原始素材 |
| --- | --- | --- | --- |
| 艾莲 | 1191 | ellen | [头像](https://static.nanoka.cc/assets/zzz/IconRoleCrop21.webp) · [立绘](https://static.nanoka.cc/assets/zzz/IconRole21.webp) |
| 朱鸢 | 1241 | zhu-yuan | [头像](https://static.nanoka.cc/assets/zzz/IconRoleCrop23.webp) · [立绘](https://static.nanoka.cc/assets/zzz/IconRole23.webp) |
| 简 | 1261 | jane | [头像](https://static.nanoka.cc/assets/zzz/IconRoleCrop24.webp) · [立绘](https://static.nanoka.cc/assets/zzz/IconRole24.webp) |
| 星见雅 | 1091 | miyabi | [头像](https://static.nanoka.cc/assets/zzz/IconRoleCrop13.webp) · [立绘](https://static.nanoka.cc/assets/zzz/IconRole13.webp) |

原本四组设计样例已经从安装包排除。

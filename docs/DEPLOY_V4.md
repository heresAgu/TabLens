# 发布 TabLens V4

V4 是可独立托管的静态网站。前端共享现有乐谱、音频与界面模块；部署产物不包含 Python 服务、测试、实验输出、本机乐谱、密钥或 `node_modules`。

## 构建

需要 Node.js 22 或更新版本。构建脚本只使用 Node 标准库，不需要启动本机服务或安装浏览器。

```powershell
npm ci --omit=dev
npm run build:v4
```

`build:v4` 对应 `node scripts/build-v4.mjs`，默认完整音源，输出 `dist/`。支持：

```powershell
node scripts/build-v4.mjs --audio=full --output=dist
node scripts/build-v4.mjs --audio=base --output=dist-base
node scripts/build-v4.mjs --audio=none --output=dist-none
```

| 模式 | 音源 | 用途 |
| --- | --- | --- |
| `full`，默认 | 原版基础吉他、钢弦、电吉他各拾音器与音箱运行资源 | 正式完整发布 |
| `base` | Git 跟踪的基础吉他与公共校准文件 | 基础音源检查；不是完整发布 |
| `none` | 不包含音源 | 轻量界面检查，使用基础合成声音 |

构建仅保留 `/v4/index.html` 入口，以及被复用的根目录、`next/`、`studio/` 前端资源。旧版 HTML 入口不发布。`/` 跳转 `/v4/`，原有 `/logo.svg`、`/audio/...` 等绝对地址保持有效。Agent 模板作为 `/AGENT_IMPORT_TEMPLATE.md` 单独发布。

输出目录含 `.tablens-build.json` 构建标记。脚本只替换有该标记的旧输出，拒绝清空未知目录、仓库根目录或源码目录。`--source` 与 `--lock` 可用于隔离验收，不改变默认仓库布局。

## 音源资源发布

基础音源位于 `app/web/audio/guitar/`，已由 Git 跟踪。八个可选包位于 `app/web/audio/instruments/`，不放进 Git 历史。包范围及必须保留的许可证见 `audio/web-audio-packlist.json`。

```powershell
# 只检查文件、manifest 引用和许可证，不打包
python scripts/pack-web-audio.py --all --list

# 并行制作八个运行包；只打包白名单 bank，不上传
python scripts/pack-web-audio.py --all --jobs 4 --output .release --tag web-audio-v1-20261205

# 单独生成对应四个 GPL SoundFont 源文件包
python scripts/pack-web-audio.py --source --source-root "原始包/SF3/FlameStudios" --output .release
```

打包器从转换后 manifest 的 `source` 与 `sourceSha256` 选择并核对四个原始 SF3；只附这四份文件、原许可证与 README、完整 GPL 文本及修改说明，不递归收集下载目录中的其他文件。公开运行包时，应在同一个 Release 保留 `web-audio-gpl-sources.zip`。NAM 包也保留模型、引擎、依赖和箱体的全部许可证。

每个包的 ZIP 根路径为 `instruments/<包名>/...`。运行资源包括 `electric-nam/engine/` 中的 JS、worklet 和 WASM；这些是网页运行依赖，不能当作测试浏览器删除。两个根级校准 JSON 由 Git 直接提供。

上传由维护者控制。打包器生成 `.release/*.zip.json` 和 `.release/web-audio-assets.json`，包含 ZIP 路径、字节数与 SHA256。上传到 GitHub Release 后，将真实地址及 SHA256 写入 `audio/web-audio-lock.json`：

```json
{
  "id": "steel",
  "url": "https://github.com/heresAgu/TabLens/releases/download/web-audio-v1-20261205/steel.zip",
  "sha256": "打包器实际计算的64位SHA256"
}
```

上面仅说明字段，示例散列不能用于发布。锁文件的 `version` 对应 Release tag。已发布版本应保留，不覆盖同一地址下的 ZIP；更新一个音源时，只发布变化的包并更新对应锁条目，其他条目可以继续引用原版本。

完整构建优先检查本地安装的全部 bank。如果缺包，则按锁文件下载相应 GitHub Release ZIP，核对 SHA256 后安全解压；缺 URL、散列不符、manifest 缺件或不安全 ZIP 都会使完整构建失败，不会悄悄生成缺音源版本。解压检查路径穿越、包外文件、符号链接、重复路径、大小与 CRC；打包器不生成 ZIP64。

## Vercel

推荐把 Vercel 项目连接到 `heresAgu/TabLens`，从 Git ref 构建。基础音源已在 Git 中，本机 CLI 上传整个仓库容易受到上传体积限制；不需要先把整个仓库再次从电脑上传到 Vercel。

项目设置：

| 设置 | 值 |
| --- | --- |
| Framework Preset | Other |
| Root Directory | 仓库根目录 |
| Install Command | `npm ci --omit=dev` |
| Build Command | `npm run build:v4` |
| Output Directory | `dist` |
| 网站入口 | `/v4/` |

仓库的 `vercel.json` 提供这些配置及根路径跳转。构建与输出目录的官方说明见 [Configuring a Build](https://vercel.com/docs/builds/configure-a-build)，项目文件说明见 [Project Configuration](https://vercel.com/docs/project-configuration)。不要把整个工作目录设成发布目录。

第一次云端完整构建会下载未被 Git 跟踪的音源 ZIP。这个传输方向是 GitHub Release → Vercel 构建机，不是电脑再次上传。后续是否重下载取决于构建环境缓存；当前脚本不把跨构建缓存视为保证，每次都可以从锁文件重建。

## 浏览器保存与缓存

在线版乐谱和偏好保存在访问者浏览器的本机存储中，不写入 Vercel 服务器目录。生产域名、预览域名与 `127.0.0.1` 的存储相互独立，旧本地乐谱应通过 JSON 导出再导入。清理站点数据、使用无痕窗口或更换浏览器前，请导出需要长期保留的乐谱。

完整音源进入部署产物，但不会在首次打开网页时一次性全部下载到浏览器；演奏需要的采样按播放逻辑加载。浏览器缓存不会减少云端构建时下载音源的流量。重复练习能否复用缓存还取决于站点缓存状态、HTTP 响应和浏览器清理策略。

当前 `/audio/...` 地址没有文件内容哈希，缓存设为一小时并要求过期重验，没有使用一年 `immutable`。只有将资源改成内容哈希或不可变版本路径后，才适合长期不可变缓存。HTML 与界面入口要求重新验证，避免部署后继续使用旧入口。

## 发布验收

- 检查构建报告为 `audioMode: full`，八个包都存在；预览地址不应误当作正式完整发布。
- `/` 能进入 `/v4/`，刷新不出现资源 404；旧版 HTML 与 `/app/server.py`、测试和私人目录不在产物中。
- 下载 Agent 模板；导入、编辑、保存和重新打开浏览器本地乐谱，确认原图不变。
- 分别试听基础吉他、钢弦与电吉他，检查滑弦、扫弦、推弦及音箱资源。
- 新浏览器首次打开时也能加载完整资源；修改版本后检查 HTML 与资源更新。

本地完整 `dist` 会额外占用一份音源空间；`.release` ZIP 也会占用额外空间。它们是生成产物，不应提交到 Git。保留共享模块不会为每个界面再复制一套音源。

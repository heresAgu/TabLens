# TabLens

把识别得到的吉他六线谱变成可编辑、可跟练的乐谱。支持原图对照、多文件编辑与播放跟随；可设置扫弦、击勾弦、滑弦、倚音、推弦曲线、揉弦和跨小节延音，也可为每首歌保存电吉他调音台设置。

## 从 GitHub 克隆后

### V4 在线版

V4 使用独立入口 `/v4/`，共用 Studio 的乐谱编辑器、播放器、调音台与指板。乐谱、原图、暂存及个人音色保存在当前浏览器的 IndexedDB，不上传服务器；不同浏览器或设备不自动同步，清理站点数据前请导出 JSON 备份。原来的三个本地版本继续使用本机服务和磁盘乐谱库。

在线版支持新建、Agent JSON 导入、原图手动关联、编辑、播放及导出。把 [读谱模板](AGENT_IMPORT_TEMPLATE.md) 和谱图交给 Agent，再打开生成的 JSON；在线版暂不提供站内 API 识谱和 PDF 转图。

运行 `npm run build:v4` 构建 `dist/`，然后 `npm run preview:v4` 在本机预览。完整构建包含已安装的全部音源；云构建从固定版本的 GitHub Release 下载缺失的可选音源，并校验 SHA256。音源按需加载，不会在打开网页时全部下载。部署与本地存储说明见 [V4 部署指南](docs/DEPLOY_V4.md)。

### 本地版

先安装 Python 依赖：`python -m pip install -r requirements.txt`。Windows 可双击 `启动TabLens.cmd`，也可运行 `python app/server.py --open-browser`；打开地址为 `http://127.0.0.1:8765`。Node.js 仅用于开发测试，测试前运行 `npm ci`。

想使用新版工作台，双击 `启动TabLens新版.cmd`，或运行 `python app/server.py --open-browser --interface next`，打开 `http://127.0.0.1:8765/next/index.html`。原来的启动器仍打开旧版；两版共用本机服务、乐谱库和音源，无需复制项目。新版提供左侧文件入口、顶部模式切换、底部播放栏与跟随指板；校谱保留原图和编辑面板，练习时可看连续原图或紧凑 TAB。两版的标签、草稿、布局与主题各自保留；切换界面前先保存，要继续修改同一首谱时从共用乐谱库打开。操作说明见 [新版与旧版](docs/USER_GUIDE.md#新版与旧版)。

第三版 Studio 使用独立入口：双击 `启动TabLens第三版.cmd`，或运行 `python app/server.py --open-browser --interface studio`，打开 `http://127.0.0.1:8765/studio/index.html`。采用柔光浅色／石墨深色、连续纸面编曲、固定音符属性区、技巧菜单和分组播放栏。程序、识谱、播放器、乐谱库与音源共用；只增加少量 HTML、CSS 和界面脚本。三版的浏览器草稿、标签和外观布局分别保存；要在版本之间继续编辑，请先保存，再从共用乐谱库打开。桌面“TabLens 第三版”快捷方式可直接启动，原有快捷方式保留。

公开仓库包含程序、提示词／实验代码和播放器实际使用的处理后吉他 WAV 采样。个人乐谱库、识别结果、歌曲图片/PDF/MP3、原始 AIFF 录音和实验输出不上传。克隆后首次打开空白乐谱，默认可用吉他采样播放；采样来源与处理方式见 `AUDIO_CREDITS.md`。切勿把 API 密钥放进代码或提交记录。

可选安装民谣钢弦、电吉他及音箱模型：双击 `安装吉他音源.cmd`，或运行 `python app/install_instruments.py`，安装后刷新页面，在播放设置的“音色”中选择。新音源使用官方完整 WAV／无损 FLAC，首次安装需下载较大的录音包；这些录音和可选模型存放在本机，不随 Git 提交。原有音源仍可使用。

## 使用

启动后，在浏览器打开 `http://127.0.0.1:8765`。编辑、保存和播放都不需要 API 密钥；只有调用模型识别新谱图时才需要配置。

选择一个入口开始：

- **导入谱图**：选择 PNG、JPG、WebP 或 PDF。PDF 先选页；分析图片、勾选小节，再调用识图模型。
- **打开文件**：导入已保存的 `.tablens.json`，或外部 Agent 按 [读谱模板](AGENT_IMPORT_TEMPLATE.md)生成的 JSON。
- **新建**：从空白小节开始写谱，无须原图。

从谱图开始练习，可以按这四步走：

1. 在“导入谱图”中检查“原图定位 / 已识别 / 待补录”数量和橙色段落。整段漏定位时，用“补漏小节：在原图框选”逐段补入，再点击“作为新谱打开”。已定位但未识别的段落会保留为关联原图的空小节；多页谱可逐页识别并“追加到当前谱”。
2. 打开底部“校对提示”，逐项定位疑问；对照右侧原图，优先核对**弦号、品位、弹奏顺序和同时弹的组合**。修改后逐小节标记“已核对”。
3. 点击 TAB 下方的节奏符号设置时值。问号表示节奏待确认，需补齐后才能整谱播放。
4. 切到“练习 → 看谱”，原图谱行会按演奏顺序连续拼接；用滚轮翻谱、Alt＋滚轮缩放，点“全屏”专注看谱。播放时跟随当前谱行；也可切到“对照”或“TAB”，按需设置变速、循环和节拍器，最后点击“保存”。

顶部标签可同时打开多首谱；点左侧文件夹图标展开文件栏，橙色圆点提示未保存修改。Ctrl+S 保存当前谱；关闭有修改的标签时，可选择保存、留在本机暂存或放弃修改。“保存”会将乐谱写入项目的 `乐谱库/`；“乐谱库”可重新打开保存的文件和本机自动暂存。“导出”则下载包含原图的 `.tablens.json`。当前自动识别主要面向清晰、水平、带下方符干的电脑排版六线 TAB；识别结果仍需人工核对，节奏及复杂技巧可在工作台补录。

具体的选音、编曲、扫弦、技巧、批量修改、保存与恢复操作见 [完整使用手册](docs/USER_GUIDE.md)。

另有独立的 [API 模板读谱 skill](skills/tablens-api-import/SKILL.md)，支持流式推理、模型自主裁图、检查修改，并打包包含原图的 Agent JSON。已用真实 API 核对通过有限小节，其他谱图和处理速度仍需验证。该入口尚未接入网页导入，原有识别流程保留。

选择的音色会随当前乐谱保存；“设置 → 新建乐谱”可指定新谱默认音色。在其他电脑上缺少对应采样包时，会临时使用可用音源，并保留文件中的原音色选择。

选择电吉他后，点击“调音台”或切换“音色”模式，边播放乐谱边调整琴型、拾音位置、音箱、均衡与空间效果。当前支持原版 FSBS 琴桥，以及 Telecaster、Les Paul 各自的琴颈／琴桥独立采样；可用选项取决于本机安装的音源。Ctrl+S 直接保存本曲音色，无需先创建预设；想在其他歌曲复用时，再存入“我的音色”。更新预设不会改变其他歌曲。详细步骤、旋钮含义和保存范围见 [音源、拾音器与调音台](docs/USER_GUIDE.md#音源拾音器与调音台)。

## 开发验证

```text
npm ci
npm test
npm run test:next-ui
npm run test:public
npm run test:layout-pdf
npm run test:agent-import
npm run test:review
npm run test:ui
npm run test:playback
npm run test:techniques
npm run test:ornaments
npm run test:vibrato
npm run test:expressive
npm run test:library
npm run test:practice
npm run test:sustain
npm run test:dynamics
npm run test:recognition
python -m unittest discover -s app/tests -p test_audio_preparation.py
python -m unittest discover -s app/tests -p test_recognition.py
python -m unittest discover -s app/tests -p test_pdf_import.py
python -m unittest discover -s app/tests -p test_local_electric.py
python -m unittest discover -s app/tests -p test_tone_library.py
```

`npm test`、`npm run test:public` 和 `npm run test:layout-pdf` 可在公开仓库的克隆环境运行；`test:public` 需要先启动本地服务和安装 Chrome。其余浏览器测试按功能可能需要可选音源，部分识别测试还需要未上传的 Duvet/Lullaby 谱图，仅适合装好相应素材的开发环境。浏览器验证使用本机 Chrome，并要求本地服务已启动；这些测试不调用识别 API。

音色扩展入口：`app/web/playback.js` 的 `Player(update, instrument)` 接受可替换的发声函数。未来采样音源接收音高、开始时间、时长及音量，并返回停止函数；循环、节拍器和光标不需要随音源重写。

吉他音源来自 `Guitar.stereo.1644.1/1644stereo/` 的15份 `mf` 和15份 `pp` AIFF录音；原始录音不上传，播放器使用的转换产物随公开仓库提供，每份原始录音可含多个音高。`app/prepare_guitar.py` 使用 NumPy 自动分音、保留来源位置并导出118份中力度44.1kHz/16位/双声道 WAV到 `app/web/audio/guitar/`；`app/prepare_guitar_soft.py` 另外导出117份轻奏 WAV 到 `soft/`，一个原始音高无法可靠提取时回退到中力度采样。转换不改动原始文件，先去除录音中的直流偏移及超低频干扰（20–40Hz平滑过渡），避免干扰污染起音检测和音量归一化。提取时检查下一音高、再次拨弦及持续静音，初步保留最多10秒的实际尾音。上扫使用轻奏采样，并以较轻的中力度起音辅助，辅助层平滑衰减到下一次同弦触弦；下扫、单音及普通同时弹沿用中力度采样。轻奏音源缺失时自动回退，`ff` 力度层暂未接入。自动提取的起音、尾音及听感仍需人工试听；超出某根弦采样范围的音使用最近采样移调。

分音后还会按毫秒级短时能量对齐起音，裁掉前导噪声。前导段足够长时，用它估计底噪并做双声道联动的保守频谱降噪，起音前25毫秒保留原声并平滑过渡，不用硬门限切除尾音。没有可靠噪声参考时只对齐，不强行降噪。采样清单记录 `attackTrimMs` 和 `noiseReduced`；4弦2品此次裁掉约115毫秒前导声。五、六弦随后使用经试听确定的 C 版处理：校准采样响度、增强延音中的清晰音高，压低非谐波杂音，并在尾段平滑淡出；处理结果由 `app/bass_processing.py` 生成，原始 AIFF 不变。音源更新后需刷新页面，释放播放器内存中的旧采样。

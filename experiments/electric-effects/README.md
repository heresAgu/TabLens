# 电吉他音箱效果试听

独立实验，网页不会自动使用这里的效果。原有音箱对比中的 A 清音、B 轻过载、C 摇滚失真共用同一份直录演奏和同一箱体响应。A 是该轮对照，不是已安装的 FreePats Clean 采样。

## Solo 分层对比

使用已经安装的完整直录音源与正式音箱代码，不修改主应用。运行 `node experiments/electric-effects/solo-render.mjs`，再运行 `python experiments/electric-effects/solo-finalize.py`，打开 `experiments/.runtime/electric-effects/solo/试听.html`。可给渲染命令加 `--reference "本机 MP3 路径"`，仅在忽略的实验目录保存参考录音末尾 32 秒。

A 为现有轻过载 55／明亮度 50；B 加温和压缩与中频塑形；C 仅给指定长音和推弦持音加揉弦；D 加少量并行延迟与短混响。四版共享原创演奏，短音按谱止音，末音完整自然衰减。每版只施加一个整体响度补偿；检查 A 与正式音源一致、揉弦实际音高变化、空间效果的直接声通路和导出末尾静音。参考录音是完整混音，本实验不宣称转录或复刻其设备。

## 可调试听

素材已准备好时，双击本目录的 `启动试听.cmd`，在 `http://127.0.0.1:8766` 打开。也可以运行 `node experiments/electric-effects/server.mjs --open`。服务仅监听本机，不影响主应用的 8765 端口。

- 播放或循环任一片段，直接拖动失真、明亮度和试听音量；切换风格不重播。
- 失真与明亮度 50 对应原试听预设，切换风格保留该风格自己的参数。“恢复默认”只恢复当前风格的两个音色参数。
- 支持暂停继续、进度定位、循环、复制参数；浏览器记住本实验的选择，不写入乐谱或主应用设置。
- 失真输入增益、输出补偿、音色与风格切换均平滑变化。输出补偿采用离线标定表，保留演奏内的轻重，不逐音自动拉平。

重新准备可调试听：先完成下面的步骤 1、2，再运行 `node experiments/electric-effects/render.mjs --dry-only` 和 `node experiments/electric-effects/calibrate.mjs`。直录演奏保存为 32 位浮点 WAV，避免增加高增益下的量化噪声。标定覆盖三风格 × 五档增益 × 三档明亮度，并独立检查中间值的响度与峰值。

验证：`node experiments/electric-effects/check-browser.mjs`。

## 固定音频对比

1. `node experiments/electric-effects/score.mjs --write` 写入试听片段及所需音高。
2. `python experiments/electric-effects/prepare.py` 获取所需直录采样、SFZ、箱体响应及来源许可。
3. `node experiments/electric-effects/render.mjs` 离线渲染。先混合全部弦，再进入共享的过载级和箱体；三版收到完全相同的演奏音频。
4. `python experiments/electric-effects/finalize.py` 做整版响度匹配、检查输出，生成可直接打开的 `experiments/.runtime/electric-effects/试听.html` 与 WAV。

`amp.mjs` 使用浏览器原生滤波器、4 倍过采样波形整形和箱体卷积，是基础效果原型，不宣称复刻特定商业音箱。无噪声门，不在连扫间截断尾音；只有试听片段最终收尾淡出。

素材：FreePats Electric Guitar FSBS Direct（CC0）；Bastian Karschewski / Jester Dyne 的 British 4×12 实测箱体响应（CC0，来源说明及副本保存在忽略的实验目录）。只截取本次需要的采样，每层保留两次真实拨弦。大文件、许可原件、渲染结果及指标放在已忽略的 `experiments/.runtime/`。

响度指标为 K 类加权及门限比较，用于试听公平性，不是认证的 EBU R128 测量；每版只有一个固定输出增益，不逐音归一化、不使用限制器。

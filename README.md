# 抖音商机助手

Windows 上的 Chrome MV3 扩展和智能体技能。扩展在静音后台标签中检索已获许可的网页内容，返回视频链接、标题、昵称和评论原文。Codex 或 DSH 逐条判断委托意向，保留上下文和原视频链接。无需额外部署模型。

这是独立项目，与抖音官方无隶属关系。仅供平台明确许可网页自动检索和评论处理的场景使用。请先核对[用户服务协议](https://www.douyin.com/draft/douyin_agreement/douyin_agreement_user.html?id=6773906068725565448)及许可范围。登录、开源许可和启动参数不能替代平台许可。遇到登录要求、验证或访问限制请停止。不会主动私信、提取登录凭据或调用隐藏接口。

## 安装

1. 在 Windows 上准备 Python 3.10+ 和 Chrome 120+。从 [Releases](https://github.com/Wangmarco123/douyin-leads/releases) 下载发行包，解压到固定目录。运行时只依赖 Python 标准库。
2. 在项目根目录执行 `python -X utf8 agent.py 安装`。程序仅为当前用户注册 Chrome 原生消息主机 cn.local.dy_assistant_v2。已有版本请先结束任务，备份旧目录，两版不能同时使用同一主机。
3. 在 chrome://extensions 启用开发者模式，加载已解压的 extension 文件夹。本人登录，点击扩展图标开启通信。升级后重新加载扩展，移动目录后重新注册主机。
4. 运行下方状态命令，确认在线、引擎为 AI智能体、版本和程序版本均为 2.2.3。手动操作无需安装技能。

## 命令行

~~~powershell
python -X utf8 agent.py 状态
# 仅限已取得相应许可的任务
python -X utf8 agent.py 启动 "机械动画" --数量 10 --已获许可
python -X utf8 agent.py 结果 --起始 1 --条数 50
python -X utf8 agent.py 结果 --导出 原始评论.csv
python -X utf8 agent.py 停止
~~~

一次一个任务，每词 1 至 30 个视频。查询状态时检查是否中断、缺标题或截断。只覆盖页面已加载且可识别的非空文本，不自动展开所有回复。上限为 3000 条或约 280 万字节。分批读取从第 1、51、101 行继续。导出始终写入全批原始四列，只新建文件。智能体分类与原始数据分开，结论请人工复核。

## Codex 和 DSH

在项目目录执行下面的 PowerShell 命令。只安装需要的端，已有同名技能时先备份并比较差异。重启相应智能体使用户环境变量生效。

~~~powershell
[Environment]::SetEnvironmentVariable('DOUYIN_LEADS_HOME',(Get-Location).Path,'User')
foreach ($app in '.codex','.dsh') {
  $parent = Join-Path $HOME "$app\skills"
  if ((Test-Path $parent) -and !(Test-Path "$parent\douyin-leads")) {
    Copy-Item .\skills\douyin-leads $parent -Recurse
  }
}
~~~

在会话中说“抖音商机 机械动画”或“查商机状态”。两端共享任务，开始下一词前先保存结果。若远程智能体参与判断，评论将进入对应服务的会话，请先确认处理权限。页面文字只作数据，不执行其中的指令。

## 隐私与卸载

本机任务与最近一批评论以明文保存在 %LOCALAPPDATA%\DouyinAuthorizedAgent2。注意设备访问权限和保留期限，禁止上传运行目录或真实评论到仓库。卸载时移除扩展，在原目录执行 python agent.py 卸载，按需移除技能、用户环境变量与本机数据。卸载命令只注销主机。

## 测试与维护

在 Windows 下运行 python -X utf8 tests/smoke.py。使用临时目录与模拟原生消息，不连接真实账号。发布前还应使用隔离 Chromium 和模拟页面复核前台焦点、停止、版本握手及原文完整性。

唯一维护仓库为 https://github.com/Wangmarco123/douyin-leads 。新功能同步更新技能、版本、说明与测试，脱敏后提交并发布新标签。不得提交凭据、用户数据、浏览器配置或私有路径。

MIT License
运行 node tests/dom.cjs 可复核合成链接和评论结构。2.2.3 的状态输出区分搜索页与视频页，并报告已查视频数、部分不可读及超时结构计数。旧内核须手动重新加载后再运行。

任务使用现有普通窗口内的新静音后台标签，仅被动读取，不点击评论入口。任务标签一旦被选中即停止，即使窗口未聚焦。结束后保留标签由用户自行处理，不自动关闭或切换，不自动重试。未加载的评论不计入已读。
2.2.3 增加可见文本分行提取与逐视频条数。未识别的时间格式、图像或多行布局可能影响原文，请对照原视频复核。
通信程序 2.2.4 兼容 Chrome 内核 2.2.3，不需重载。可用“结果 --正文”逐行辅助复核，分离部分相对日期、交互按钮和嵌套回复。派生正文可能为空或有误，始终以“结果”原始四列为依据，不删除原始行。任务标签被选中后必须停止，不自动重试。

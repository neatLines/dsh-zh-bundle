# dsh-zh-bundle

DeepSeek Harness 的中文工程助手。通过 DSH 原生插件管理器加载，包含四个可独立启停的插件。无需外部服务或额外启动参数。

## 安装

当前版本适配 **DSH 0.3.0-rc.4**，已在 Linux、Node.js 24 和 Web Profile 下验证。使用命令行安装时，确保 `pnpm` 在 PATH 中。

从源码目录打包安装，或直接使用下载的同名压缩包。

```bash
npm pack
dsh plugin --profile web add "$PWD/dsh-zh-bundle-0.2.2.tgz"
dsh web
```

发布到 npm 后，可直接使用包名安装。

```bash
dsh plugin --profile web add dsh-zh-bundle
```

在 Web 侧边栏的插件页查找「DSH 中文工程助手」。没有启用热重载时，重启该 Profile 后应用变更。

## 功能

| 插件 ID | 行为 |
| --- | --- |
| `dsh-zh-bundle-engineer` | 为主智能体添加中文工程指引，涵盖执行、协作、验证和进度沟通。项目专属要求仍放在 AGENTS.md。 |
| `dsh-zh-bundle-localization` | 中文化已知系统提示词，跟随团队协作开关，保留模型名、可用工具和并发限制。段落原文校验不匹配时保留原文。 |
| `dsh-zh-bundle-progress` | 主智能体静默 90 秒，或静默 60 秒且连续至少 8 轮只调用工具时轻提醒，180 秒后加强提醒，之后每隔至少 180 秒再提醒。附带可用的子智能体状态。仅在组装下一步上下文时生效，无法打断长调用。 |
| `dsh-zh-bundle-thinking` | 仅对 csi-provider 下名称以 deepseek- 开头且未显式关闭推理的模型生效。根据用户输入提醒模型使用中文，子智能体可继承主会话的语言。 |

中文推理提醒采用消息级提示。首次明确检测到英文推理后，在下一步补充短提示。此后每连续 4 步英文再提醒一次，检测到中文后恢复首次触发规则。混合语言和长会话历史可能影响效果，无法保证推理语言。

## 进度及诊断

同一条助手消息中的多个工具调用只计一轮。出现可见正文后重新计时。进度插件不读取工具参数和结果，不主动唤醒模型或强制续跑。

在安装了命令服务的会话中输入 `/dsh-zh status`，查看最近一次系统提示词组装时的原文匹配、实际替换、原文变化及未参与规则。统计只覆盖本插件处理阶段，按会话保存在内存中，不记录原始提示词。重新加载后要等下一次组装才有数据。

## 配置

可以在插件页独立关闭任一项，也可以在 Web Profile 的 `cordis.patch.yml` 中按 ID 覆盖。例如，仅关闭定时进度提醒时加入以下条目。

```yaml
- id: dsh-zh-bundle-progress
  disabled: true
```

工程指引中的阶段性汇报要求仍会保留。若需临时暂停中文推理提醒，将 `$DSH_HOME/zh-thinking.mode` 写为 `off`，写回 `auto` 或删除文件即可恢复。默认目录为 `~/.dsh`。同一 DSH_HOME 下的实例共享该开关，下一步读取，已写入会话的消息会保留。

## 卸载

```bash
dsh plugin --profile web remove dsh-zh-bundle
```

## 开发验证

在源码目录运行 `npm test` 和 `npm run test:integration`。集成测试使用临时 Profile 安装实际压缩包，通过本地模拟接口验证请求与工具循环，需确保 127.0.0.1 的 19357 端口空闲。测试不调用真实模型。

运行 `npm run experiment` 可单独验证时间与技能目录中文化，以及隐藏编辑工具时的跨工具指引裁剪。实验仅使用本地模拟响应，实验代码不随 npm 包分发。

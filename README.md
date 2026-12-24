# dsh-zh

给 DeepSeek Harness（DSH）Web 模式使用的中文工程提示词和插件。通过 DSH 的 `--patch` 加载，无需修改安装包或启动代理。已在 Linux、Node.js 24 和 DSH 0.3.0-rc.4 上验证。

## 快速启动

先准备好可独立运行的 DSH 和模型配置。仓库本身无需安装 npm 依赖。

```bash
git clone https://github.com/neatLines/dsh-zh.git
cd dsh-zh
./codex-remote-dsh web --host 127.0.0.1 --no-open
```

也可以直接运行下面的命令。

```bash
dsh web --patch "$PWD/engineer.yml" --patch "$PWD/lean.yml" --host 127.0.0.1 --no-open
```

使用 Codex Remote 时，将 DSH 可执行文件路径指向仓库中 `codex-remote-dsh` 的绝对路径。包装脚本仅在首个参数为 `web` 时加载插件。服务环境找不到 dsh 时，将 `DSH_BIN` 设为原始 dsh 的绝对路径。

通过 Tailscale Serve 等转发访问时，可将 `DSH_TRUSTED_HOST` 设为浏览器实际访问的主机名和端口。它只传递给 `--trusted-host`，不会开启监听或配置转发。默认不添加额外可信主机。

## 功能与边界

| 文件 | 作用 |
| --- | --- |
| [engineer.txt](engineer.txt) | 主智能体的通用工程规则，包含任务推进、汇报、委派与验证。项目专属要求留给各自的 AGENTS.md。 |
| [lean.mjs](lean.mjs) | 按段落名和 SHA-256 匹配已知系统提示词并中文化。保留动态模型名、工具名和并发限制。团队开关改变时重新选择协作指引，不开启团队功能。 |
| [progress.mjs](progress.mjs) | 主智能体静默 90 秒后轻提醒，180 秒后加强提醒，此后约每 180 秒再提醒。包含可用的子智能体状态。只能在组装下一步上下文时生效，无法打断正在进行的长调用，也不保证准时汇报。 |
| [zh-thinking.mjs](zh-thinking.mjs) | 对 csi-provider 下以 deepseek- 开头且未显式关闭推理的模型，根据用户语言添加提醒。子智能体可继承主会话语言。 |

升级 DSH 后，原文发生变化的段落会保留原文。工具的参数定义和描述仍按 DSH 原样发送。修改提示词或插件代码后，重新启动加载它们的 DSH 进程。

## 中文提醒

```bash
./zh-thinking status
./zh-thinking off
./zh-thinking auto
```

默认 auto。开关写入本地忽略的 `zh-thinking.mode`，同一目录下的实例共享设置，下一步读取，无需重启。只需中文提醒时可单独加载 `zh-thinking.yml`，完整的 `lean.yml` 已包含它，请勿重复加载。

中文输入首次触发简短提示。连续两次检测到明显英文推理后再提醒，如果下一次仍为英文则升级为完整提示。检测到中文后重置计数。检测依赖启发式规则，代码和混合语言可能影响判断。

这是消息级提示，没有使用推理预填充。关闭开关只停止新增提醒，不删除历史消息。长会话中的英文上下文仍可能影响输出。比较效果时建议使用新会话，或在保留原会话的前提下用压缩后的副本测试。

## 验证与回退

```bash
npm test
npm run test:integration
```

单元测试覆盖进度阈值、子任务状态、语言切换和去重。集成测试使用临时 DSH_HOME 和本地模拟响应，需安装 DSH 并确保 127.0.0.1 的 19357 端口空闲。它验证团队模式切换、请求中的系统提示词和连续英文时的纠偏行为，不衡量真实模型正确率。

要完全停用插件，恢复原始 dsh 启动命令并移除这两项 patch。仓库不包含服务凭据、私有会话、模型请求抓包或机器专属配置。

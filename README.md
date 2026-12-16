# DSH 编程双人设

为 DeepSeek Harness 增加两张可选的 Agent 预设卡。**只换人设提示词，模型仍由你选择。** 不接入外部 CLI，不要求另配 API Key，不替换已有预设。

| 预设 | 工作习惯 | 子智能体分工 |
| --- | --- | --- |
| **Codex · 6.3** | 接到实现任务后，主动推进修改、验证和交付 | 主智能体负责关键步骤，把可独立完成的兼容性检查、测试或实现并行分出去，最后统一验证 |
| **Claude · Code** | 先沿代码路径找原因，做小而完整的改动 | 简单任务自己做，优先把跨模块探索、大量日志筛选和独立复核交给子智能体 |

两张卡都区分普通提问和执行请求。可以独立说明的工作使用 `subagent`，确实需要此前对话时才使用 `subagent_fork`。这是对模型的行为引导，不强制调用、不指定子模型，也不修改权限或并发上限。实际派工取决于模型和当前会话能力，可能产生额外用量。

## 安装和使用

1. 需要包含「标准模式」的 DSH（支持范围 `^0.3.0-rc.2`）。在 **插件 → 添加插件** 中使用以下 GitHub Release 安装地址，或从 [发布页](https://github.com/GV-megumi/dsh-coding-personas/releases) 选择对应版本的 `.tgz` 附件。

   ```text
   https://github.com/GV-megumi/dsh-coding-personas/releases/download/v1.0.0/dsh-coding-personas-1.0.0.tgz
   ```

2. 新建会话，在发送第一条消息前，点工作区旁的**当前模式名**（例如「标准模式」），选择 **Codex · 6.3** 或 **Claude · Code**。这只影响本次会话。在设置页点击预设卡片则会改变新会话的默认选择。如果只看到旧列表，刷新页面后再新建会话。
3. 想恢复原有行为，在新会话选择「标准模式」即可。若要移除插件，先将默认预设切回内置项；已绑定这两张卡的历史会话在重启后可能需要重新启用本插件才能继续。

## 继承规则

插件在加载时读取当前已生效的 `standard` 声明，分别深拷贝其子插件树，只替换 `@deepseek-ai/dsh-persona` 的 `prefix`（人设前缀），再注册 `coding-codex` 和 `coding-claude`。模型占位符、原有后缀、工具说明、计划模式、压缩、技能、隔离组和平台条件按标准模式保留。标准声明在配置重载时换版，新卡随之更新；正在使用的会话保留其原版本。按预设 ID 单独启用的第三方扩展仍遵循各自的规则。

没有新工具、后台进程、网络请求或安装脚本。插件只读取包内的两份人设文本；不访问 Codex、Claude 或 CC Switch 的本机配置。需要标准模式中有且只有一个启用的人设项，插件不会在源配置不可用时自建一套替代工具。

## 提示词和参考范围

- [Codex 人设](prompts/codex.md)：以 GPT-6.3 Astra 主版本的协作风格、持续推进、进度反馈和主从分工为参考，按 DSH 的工具语义重新编写。
- [Claude 人设](prompts/claude.md)：参考 [Anthropic 子智能体指南](https://code.claude.com/docs/en/sub-agents)、[工程实践](https://code.claude.com/docs/en/best-practices) 和 [Claude Code 2.1.348 发布说明](https://github.com/anthropics/claude-code/releases/tag/v2.1.348)。截至 2026-12-16，第三方 [Piebald-AI 提示词目录](https://github.com/Piebald-AI/claude-code-system-prompts/releases/tag/v2.1.337) 的全量版本为 2.1.337，后续[变更记录](https://github.com/Piebald-AI/claude-code-system-prompts/blob/288236ab65f5e2c588964208b3ef4f8e63488643/COMPILED-PROMPT-CHANGES.md)只覆盖部分变化。

两者都是针对 DSH 的非官方原创改写，不是上游完整系统提示词，项目与 OpenAI、Anthropic 无隶属关系。

## 开发

使用 Node.js 22 或 24，无需安装第三方依赖。

```sh
npm test
npm run build
```

构建会先运行测试，再生成可安装的 `.tgz`。在设置了 `DSH_INSTALL_DIR` 且能直接读取 DSH 软件包的环境中，测试还会用已安装的 Cordis、预设注册表、人设插件和系统提示词渲染器检查标准模式继承、子智能体沿用、热重载及卸载。该测试不连接模型，非人设工具模块用空实现代替，比较其声明及启用状态，不执行工具。未设置此环境变量时仅运行独立测试。

MIT License

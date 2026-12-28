# DSH 编程双人设

为 DeepSeek Harness 的标准模式增加四个编程预设。每个预设只调整人设提示词，模型仍由你选择。插件沿用标准模式的工具，无需另配 API Key 或安装外部 CLI。

| 预设 | 工作方式 |
| --- | --- |
| **Codex · 6.3** | 主动推进实现和验证，按需分出可独立完成的检查或修改。 |
| **Claude · Code** | 沿代码路径定位原因，优先将跨模块探索、日志筛选和独立复核交给子智能体。 |
| **Codex · Ultra** | 面对多模块迁移等复杂任务，按文件划分并行修改范围，由主智能体集成并验证。 |
| **Claude · Ultracode** | 面对多个可能的根因，并行调查，再安排独立复核并汇总证据。 |

## 什么时候用 Ultra？

当任务可以拆成多项独立工作时，选择 **Codex · Ultra** 或 **Claude · Ultracode** 可以让主智能体优先并行分工。简单问题、小改动和必须顺序完成的步骤仍直接处理。可以随时说“这次不用子智能体”。

- **DSH 0.4** 沿用标准模式的 `subagent`，仅在工作需要当前会话历史时使用 `subagent_fork`。主智能体负责分工、跟进失败项和验证最终结果。展开会话中的子智能体调用即可查看实际分工。
- **旧版兼容**　DSH 从 `0.3.0-rc.3` 起移除了 `workflow` 工具。在仍启用该工具的旧版标准模式中，Ultra 继续优先使用原来的脚本工作流。两种路径都保留原有预设 ID。
- **用量和权限**　并行工作可能增加模型调用和费用。预设只提供提示词指引，实际委派取决于任务和可用工具。工具权限、并发上限和团队设置保持不变。

## 安装和使用

1. 需要包含「标准模式」的 DSH（支持范围 `^0.3.0-rc.2 || ^0.4.0-rc.1`）。在 **插件 → 添加插件** 中使用以下 GitHub Release 安装地址，或从 [发布页](https://github.com/GV-megumi/dsh-coding-personas/releases) 选择对应版本的 `.tgz` 附件。

   ```text
   https://github.com/GV-megumi/dsh-coding-personas/releases/download/v1.2.1/dsh-coding-personas-1.2.1.tgz
   ```

2. 新建会话，在发送第一条消息前，点工作区旁的**当前模式名**（例如「标准模式」），选择上表中的预设。空间不足时，入口可能只显示模式图标和下拉箭头。这里的选择只影响本次会话。在设置页点击预设卡片则会改变新会话的默认选择。如果只看到旧列表，刷新页面后再新建会话。
3. 想恢复原有行为，在新会话选择「标准模式」即可。若要移除插件，先将默认预设切回内置项；已绑定本插件预设的历史会话在重启后可能需要重新启用本插件才能继续。

## 恢复已有会话

如果升级后打开旧会话时提示 `Unknown agent preset: coding-codex-ultra` 等错误，先确认本插件已启用并更新至 1.2.1 或更高版本。保存未发送的草稿和附件，完全退出 DSH 后重新打开原会话。修复版沿用四个预设的原始 ID，无需修改会话历史。

## 继承规则

插件在加载时读取当前已生效的 `standard` 声明，分别深拷贝其子插件树，只替换 `@deepseek-ai/dsh-persona` 的 `prefix`（人设前缀）。普通版保留 `coding-codex` 和 `coding-claude`；Ultra 版另用 `coding-codex-ultra` 和 `coding-claude-ultra`。模型占位符、原有后缀、工具说明、计划模式、压缩、技能、隔离组和平台条件按标准模式保留。标准声明在配置重载时换版，新卡随之更新；正在使用的会话保留其原版本。按预设 ID 单独启用的第三方扩展仍遵循各自的规则。

插件本身不新增工具、后台进程、网络请求或安装脚本，只读取包内的人设文本和对应的分工指引；不访问 Codex、Claude 或 CC Switch 的本机配置。需要标准模式中有且只有一个启用的人设项，插件不会在源配置不可用时自建一套替代工具。

## 提示词和参考范围

- [Codex 人设](prompts/codex.md)：以 GPT-6.3 Astra 主版本的协作风格、持续推进、进度反馈和主从分工为参考，按 DSH 的工具语义重新编写。
- [Claude 人设](prompts/claude.md)：参考 [Anthropic 子智能体指南](https://code.claude.com/docs/en/sub-agents)、[工程实践](https://code.claude.com/docs/en/best-practices) 和 [Claude Code 2.1.348 发布说明](https://github.com/anthropics/claude-code/releases/tag/v2.1.348)。截至 2026-12-16，第三方 [Piebald-AI 提示词目录](https://github.com/Piebald-AI/claude-code-system-prompts/releases/tag/v2.1.337) 的全量版本为 2.1.337，后续[变更记录](https://github.com/Piebald-AI/claude-code-system-prompts/blob/288236ab65f5e2c588964208b3ef4f8e63488643/COMPILED-PROMPT-CHANGES.md)只覆盖部分变化。
- Ultra 依据标准模式中启用的工具选择[子智能体分工指引](prompts/ultra-subagents.md)或[旧版脚本工作流指引](prompts/ultra.md)。普通版不加载这两段指引。

以上都是针对 DSH 的非官方原创改写，不是上游完整系统提示词，项目与 OpenAI、Anthropic 无隶属关系。

## 开发

使用 Node.js 22 或 24，无需安装第三方依赖。

```sh
npm test
npm run build
```

构建会先运行测试，再生成可安装的 `.tgz`。在设置了 `DSH_INSTALL_DIR` 且能直接读取 DSH 软件包的环境中，集成测试会加载已安装的 Cordis、预设注册表、人设插件、原生工具注册表和子智能体工具。旧版标准模式声明工作流工具时，测试也会加载对应插件。测试验证宿主版本兼容性、标准模式继承、工具声明与提示词、子智能体沿用、热重载及卸载。测试不会连接模型或启动真实子任务。未设置此环境变量时仅运行独立测试。

MIT License

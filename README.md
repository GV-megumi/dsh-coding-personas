# DSH 编程双人设

为 DeepSeek Harness 增加 Codex 和 Claude 两种编程风格，每种都有普通版和动态工作流版。**只换人设提示词，模型仍由你选择。** 不接入外部 CLI，不要求另配 API Key，不替换已有预设。

| 预设 | 工作习惯 | 子智能体分工 |
| --- | --- | --- |
| **Codex · 6.3** | 接到实现任务后，主动推进修改、验证和交付 | 主智能体负责关键步骤，把可独立完成的兼容性检查、测试或实现并行分出去，最后统一验证 |
| **Claude · Code** | 先沿代码路径找原因，做小而完整的改动 | 简单任务自己做，优先把跨模块探索、大量日志筛选和独立复核交给子智能体 |
| **Codex · Ultra** | 继承 Codex · 6.3，复杂任务优先用工作流 | 例如迁移多个模块：按文件划分并行修改范围，分批验证，最后统一检查集成结果 |
| **Claude · Ultracode** | 继承 Claude · Code，复杂任务优先用工作流 | 例如排查多个可能的根因：并行取证，由独立智能体尝试反证，再汇总已确认的问题 |

## 什么时候用 Ultra？

选择 **Codex · Ultra** 或 **Claude · Ultracode**，即为本会话提出明确请求：对适合拆成多项独立工作的复杂任务，优先使用 DSH 原生 `workflow` 工具。无需每次重复写“使用工作流”。要临时停用，直接说“这次不用工作流”；要恢复普通策略，在新会话选普通版。

- **适合工作流**：例如“只读审查所有模块的错误处理，逐项复核后按严重程度汇总”。主智能体先确认范围，再按实际任务设计并行步骤、独立复核和汇总方式。
- **确认是否启动**：在对话中展开「运行工作流」（`workflow`），查看实际运行记录和状态。如果调用在参数校验时就失败了，工作流并未启动。仅有团队任务看板或普通子智能体也不代表已启动工作流。
- **不必启动工作流**：例如“这个函数做什么？”或“修正一处拼写”。简单任务直接处理，只需一两个帮手时优先用普通子智能体。四张卡都区分提问和执行请求，只有确实需要对话历史时才用 `subagent_fork`。
- **用量和限制**：工作流可能增加模型调用和费用。这是提示词引导，不是强制调度或推理强度开关。不会修改工具权限、并发上限或团队协作设置；工具不可用时，提示模型说明原因并使用允许的替代方式。普通版仍可按单次明确请求使用原生工作流。

## 安装和使用

1. 需要包含「标准模式」的 DSH（支持范围 `^0.3.0-rc.2`）。在 **插件 → 添加插件** 中使用以下 GitHub Release 安装地址，或从 [发布页](https://github.com/GV-megumi/dsh-coding-personas/releases) 选择对应版本的 `.tgz` 附件。

   ```text
   https://github.com/GV-megumi/dsh-coding-personas/releases/download/v1.1.0/dsh-coding-personas-1.1.0.tgz
   ```

2. 新建会话，在发送第一条消息前，点工作区旁的**当前模式名**（例如「标准模式」），选择上表中的预设。空间不足时，入口可能只显示模式图标和下拉箭头。这里的选择只影响本次会话。在设置页点击预设卡片则会改变新会话的默认选择。如果只看到旧列表，刷新页面后再新建会话。
3. 想恢复原有行为，在新会话选择「标准模式」即可。若要移除插件，先将默认预设切回内置项；已绑定本插件预设的历史会话在重启后可能需要重新启用本插件才能继续。

## 继承规则

插件在加载时读取当前已生效的 `standard` 声明，分别深拷贝其子插件树，只替换 `@deepseek-ai/dsh-persona` 的 `prefix`（人设前缀）。普通版保留 `coding-codex` 和 `coding-claude`；工作流版另用 `coding-codex-ultra` 和 `coding-claude-ultra`。模型占位符、原有后缀、工具说明、计划模式、压缩、技能、隔离组和平台条件按标准模式保留。标准声明在配置重载时换版，新卡随之更新；正在使用的会话保留其原版本。按预设 ID 单独启用的第三方扩展仍遵循各自的规则。

插件本身不新增工具、后台进程、网络请求或安装脚本，只读取包内的人设文本和共享工作流指引；不访问 Codex、Claude 或 CC Switch 的本机配置。需要标准模式中有且只有一个启用的人设项，插件不会在源配置不可用时自建一套替代工具。

## 提示词和参考范围

- [Codex 人设](prompts/codex.md)：以 GPT-6.3 Astra 主版本的协作风格、持续推进、进度反馈和主从分工为参考，按 DSH 的工具语义重新编写。
- [Claude 人设](prompts/claude.md)：参考 [Anthropic 子智能体指南](https://code.claude.com/docs/en/sub-agents)、[工程实践](https://code.claude.com/docs/en/best-practices) 和 [Claude Code 2.1.348 发布说明](https://github.com/anthropics/claude-code/releases/tag/v2.1.348)。截至 2026-12-16，第三方 [Piebald-AI 提示词目录](https://github.com/Piebald-AI/claude-code-system-prompts/releases/tag/v2.1.337) 的全量版本为 2.1.337，后续[变更记录](https://github.com/Piebald-AI/claude-code-system-prompts/blob/288236ab65f5e2c588964208b3ef4f8e63488643/COMPILED-PROMPT-CHANGES.md)只覆盖部分变化。
- [Ultra 工作流指引](prompts/ultra.md)：参考 [Claude Code 动态工作流](https://code.claude.com/docs/en/workflows) 的按需编排方式，按 DSH 原生工具的脚本、元数据及失败处理约定编写。只有两个工作流版加载这段指引。

以上都是针对 DSH 的非官方原创改写，不是上游完整系统提示词，项目与 OpenAI、Anthropic 无隶属关系。

## 开发

使用 Node.js 22 或 24，无需安装第三方依赖。

```sh
npm test
npm run build
```

构建会先运行测试，再生成可安装的 `.tgz`。在设置了 `DSH_INSTALL_DIR` 且能直接读取 DSH 软件包的环境中，集成测试会加载已安装的 Cordis、预设注册表、人设插件、原生工具注册表和工作流插件，检查标准模式继承、工作流工具声明与提示词、子智能体沿用、热重载及卸载。测试不连接模型、不运行工作流脚本，其余工具仅比较声明。未设置此环境变量时仅运行独立测试。

MIT License

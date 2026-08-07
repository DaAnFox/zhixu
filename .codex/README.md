# 项目内置技能(Skills)

本目录存放「知序」项目自带的 Codex 技能,当前为 **Superpowers v5.1.3**(作者 Jesse Vincent,MIT 协议)。

## 来源

- 官方插件市场:openai-api-curated / superpowers
- 上游仓库:https://github.com/obra/superpowers
- 本地缓存:`.codex/plugins/cache/openai-api-curated/superpowers/11c74d6b`(安装时的版本快照)
- 许可与版权声明见 `LICENSE-superpowers`,插件说明见 `README-superpowers.md`

## 目录结构

`skills/` 下每个子目录是一个独立技能,含 `SKILL.md` 及其引用文件(agents/、scripts/、references/ 等),共 14 个:

- `using-superpowers` — 入口技能,任何任务开始前先检查技能是否适用
- `brainstorming`、`writing-plans`、`executing-plans`、`subagent-driven-development`、`dispatching-parallel-agents` — 需求与实现流程
- `test-driven-development`、`systematic-debugging`、`verification-before-completion` — 质量铁律
- `requesting-code-review`、`receiving-code-review`、`finishing-a-development-branch`、`using-git-worktrees` — 协作与收尾
- `writing-skills` — 技能本身的编写与验证

## 更新方式

从上游或插件市场升级 Superpowers 后,重新同步 `skills/` 目录、`LICENSE-superpowers` 与 `README-superpowers.md`,并保持 `README.md` 中的版本号一致。

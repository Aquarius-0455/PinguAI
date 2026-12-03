---
name: code-review
description: 对 TypeScript、Python 或 SQL 代码进行工程级安全、性能与规范审查。
---

# 深度代码审查技能 (Code Review Skill)

本技能指导 Agent 按照高标准的工程质量体系审查代码。

## 审查维度
1. **安全性 (Security)**：
   - 检查是否存在 SQL 注入风险（必须使用参数化绑定）。
   - 检查敏感凭证（API Key、Token）是否明文硬编码。
   - 检查越界文件路径（路径遍历、`..` 符号逃逸）。
2. **性能与可靠性 (Performance & Reliability)**：
   - 是否存在未捕获的 Promise 异常与 async/await 遗漏。
   - 循环中是否存在重复的 I/O 或数据库 N+1 查询。
   - 资源是否妥善释放（文件句柄、数据库连接）。
3. **可维护性与风格 (Maintainability)**：
   - 是否有清晰的命名和类型约束（避免滥用 `any`）。
   - 模块职责是否单一，函数是否过长。

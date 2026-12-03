---
name: database-query
description: 执行安全只读 SQL 查询、多表关联与数据聚合统计。当用户需要分析业务数据或生成报表时激活。
---

# 数据库安全查询技能规范 (Database Query Skill)

本技能指导 Agent 如何对业务数据库进行安全、高效的只读查询与数据分析。

## 核心安全准则 (Hard Constraints)
1. **只允许 SELECT 查询**：严禁执行任何 `INSERT`、`UPDATE`、`DELETE`、`DROP`、`ALTER` 或 `SELECT INTO`。
2. **强制分页约束**：任何可能返回多行数据的查询，必须显式带上 `LIMIT 200`，避免撑爆内存与上下文。
3. **软删除过滤**：业务表通常含有 `deleted` 列，参与查询的表务必带上 `deleted = 0`。
4. **时间过滤**：大表统计建议明确指定时间范围（例如 `created_at >= '2026-01-01'`），避免全表慢扫描。
5. **别名规范**：多表 JOIN 时，同名字段必须使用 `AS` 显式重命名（例如 `p.id AS product_id`）。

## 执行方式
Agent 可通过配套的执行工具（如 `safe_cli` 或 `run_script`）提交经过严格审计的 SQL，并在收到结果后为用户整理出结构化 Markdown 表格或数据洞察。

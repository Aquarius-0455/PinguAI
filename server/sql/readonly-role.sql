-- 为 safe_sql_query 与条件巡检创建只读数据库角色。
-- 用数据库管理员账号执行，先把 <密码> 换成强密码，然后在 server/.env 里配置：
--   SQL_READONLY_DATABASE_URL=postgresql://pingu_readonly:<密码>@localhost:5432/pinguai

CREATE ROLE pingu_readonly LOGIN PASSWORD '<密码>';
GRANT CONNECT ON DATABASE pinguai TO pingu_readonly;
GRANT USAGE ON SCHEMA public TO pingu_readonly;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO pingu_readonly;

-- ai_model 存着各厂商的 API Key：撤销整表读取权限，只授权除 api_key 以外的列。
-- 授权之后 SELECT * FROM ai_model 会被数据库拒绝，查询时需要写明列名。
REVOKE SELECT ON ai_model FROM pingu_readonly;
DO $$
DECLARE cols text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ') INTO cols
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'ai_model' AND column_name <> 'api_key';
  EXECUTE format('GRANT SELECT (%s) ON ai_model TO pingu_readonly', cols);
END $$;

ALTER ROLE pingu_readonly SET default_transaction_read_only = on;
ALTER ROLE pingu_readonly SET statement_timeout = '5s';

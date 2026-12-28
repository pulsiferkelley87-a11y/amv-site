# 小太阳研究台：每日数据更新

`studio-refresh.yml` 在工作日下午设置多次调度尝试（北京时间 16:17、16:43、
17:11、17:47），抓取当日已发布的 AMV 与板块洞察数据，并重新获取全 A 目录
及日 K 归档。GitHub 的定时事件可能延迟或丢失，后续时段会重试；一旦当日
Shanghai 日期对应的 `asOf` 已发布，后续定时触发自动跳过，不重复抓取。
它先在临时目录生成完整的不可变版本，校验文件大小和 SHA-256，再原子更新
`studio-data/manifest.json`。AMV 与板块洞察在上游可能分时发布，因此清单分别
记录 `asOfBySection`：新发布的分区可以独立更新，另一分区继续使用已校验的旧版，
绝不倒退。页面按自己的分区显示数据日期。个股公开日 K 归档是可选分区，其公共
行情源暂时不可用时保留上一版并继续发布其他新分区。内容没有变化时退出且不提交；
AMV/板块洞察的认证与抓取仍失败时任务失败，保留上一版。
现有 Pages 工作流负责把已提交的版本部署到网页，日更工作流不直接部署。

## 仓库配置

- `ONECHART_SESSION`：已登录账号的 `onechart_member_session` 会话值，仅存于
  GitHub Actions Secrets。会话有过期时间，不能视为永久凭据。
- `ONECHART_USERNAME`、`ONECHART_PASSWORD`（可选）：上游账号凭据。两者同时
  配置时，后台先尝试登录换取会话，失败才回退到已保存会话。账号的原生密码登录
  尚未用真实凭据实跑；若上游启用验证码、二次验证或密码失效，需要续期会话。
- 工作流只读原站，不调用下单、账户改写或交易接口；Cookie/密码不会写进发布
  文件、仓库、日志或客户端。推送使用 Actions 内置令牌（若配置了 `GH_PAT` 则
  使用该令牌）。

## 本地检查

```powershell
python -m pip install "requests>=2.31,<3" "pypinyin==0.56.0"
python backend/refresh.py --cookie-file C:\private\browser-session.json
# 使用同一批归一化结果复算：若指纹一致应输出 unchanged
python backend/refresh.py --from-raw --raw-dir C:\private\normalized-cache
```

网页启动时从 `studio-data/manifest.json` 读取当前版本与内容寻址目录，并以
`asOfBySection` 按下发分区核对自身快照日期；manifest
或资源加载失败会回退到构建中自带的静态基线。个股 K 线在点击时按需加载自己
域名下的版本化分片。上游授权暂停、会话过期、目标站点维护或网络异常时，后台
保持上次成功版本；GitHub 会向仓库维护者报告失败的任务。

行情来自公开行情接口和已授权账号可访问的数据，只供研究展示，不构成交易指令，
也不保证与原站收费终端的所有专有口径一致。

## 独立自算研究快照（V1）

`selfcalc.py` 读取独立 Tushare Pro 日线归档，不读取原站响应，计算已核验的
AMV 变换及四项动能分子（量能奖励 BUFF、涨幅惩罚 ZPEN、J 惩罚 JPEN、RSI 惩罚
RPEN）。浏览器端的同一套算术在 `src/solar-engine.js`，通过登录门禁后可访问
`selfcalc.html`。`verify_selfcalc.mjs` 会从原始日线逐只重建股票因子，并与
`build/studio-assets/selfcalc-data.js` 的全部最新截面比较；当前 5,577 只证券、
27,885 个字段逐一相符（舍入后最大差为 0）。

该快照覆盖 250 个交易日（2025-12-16 至 2026-12-25），是独立行情上的研究试算。
公式先在板块级序列上核验，再外推到个股；它不等同于原站完整动能总分，也不包含
仍未知的 MOM_VPEN 生成、RSI3 为正时的 MOM_BASE 分支、MOM_X 与最终展示门控。
AMV 绝对值保留为候选模型，不用统计拟合值冒充原值。V1 为静态快照，尚未把
Tushare 拉取与自算数据重建接入上面的定时工作流。

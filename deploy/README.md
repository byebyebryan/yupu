# 发布《榆浦》

[官网](https://yupu.byebyebryan.com/)由 Cloudflare Workers Static Assets 提供。书稿和网页都在公库的 [docs](../docs) 里。发布只取 [release.py](release.py) 清单上的文件。增减图片、字体或篇目时，同时核对清单、站内链接和站点地图。

## 发布一次

合并或推送到本库的 main 后，[GitHub Actions](https://github.com/byebyebryan/yupu/actions/workflows/release.yml) 依次执行三步。

1. 核对文件、链接、目录锚点、书签版本和搜索信息。在浏览器中试读、续读、切换夜间模式、关闭统计并访问模拟留言簿。拉取请求到这一步就结束。
2. 将同一提交发布到试读站，核对禁抓取、禁缓存和站外连接限制，逐个比对文件。
3. 试读通过后更新官网，核对线上提交、文件内容、旧网址、分段下载、HTTPS 跳转和缺页。正式域名的响应头 `X-Yupu-Revision` 记录提交号。

发布任务按分支排队。两个环境各用一个只授予对应 Worker 编辑权的 Cloudflare 令牌，只接受 main 分支。凭据存放在 GitHub 的环境密钥中。改动域名和 DNS 不属于日常发布。

## 检查和恢复

在仓库根目录用 Python 3.11 以上和 Node.js 22 以上运行以下命令。浏览器测试可用 `CHROME_BIN` 指定已安装的 Chrome。

~~~sh
python3 -B deploy/test_release.py
node --check deploy/worker.mjs
npm ci --prefix deploy --ignore-scripts --no-audit --no-fund
npx --prefix deploy playwright-core install chromium --only-shell
npm --prefix deploy test
~~~

发布后检查失败时，脚本会先确认线上仍是本次部署，再尝试恢复刚才使用的版本。查看 Actions 日志里的新旧版本号。如遇中断，先核实实际生效的版本和线上响应。可在 Cloudflare 对应 Worker 的 Deployments 中选择上一次通过检查的版本回退。

要修正内容，请在 main 上提交修正或撤销有问题的提交。要重新发布当前版本，请在 Actions 中选择 **Run workflow** 和 **main**。旧任务重跑时会核对最新提交，避免覆盖新版。

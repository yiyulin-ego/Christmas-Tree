# Christmas Tree

移动端 3D 粒子圣诞树。主人可以上传拍立得照片和背景音乐，访客通过只读链接查看同一棵树。

## 云端同步

照片和音乐不能只保存在静态网页里。GitHub Pages 只能提供文件，不能接收和保存主人上传的内容，因此本项目使用 Cloudflare Workers + KV 作为最小的共享存储。

### 首次部署

1. 安装依赖并登录 Cloudflare：

   ```powershell
   pnpm install
   pnpm exec wrangler login
   ```

2. 创建 KV 命名空间：

   ```powershell
   pnpm exec wrangler kv namespace create TREE_DATA
   ```

3. 把命令输出的命名空间 ID 填入 `wrangler.toml` 中的 `REPLACE_WITH_YOUR_KV_NAMESPACE_ID`。

4. 生成并设置主人同步密钥：

   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   pnpm exec wrangler secret put OWNER_SECRET
   ```

   第二条命令会提示输入刚才生成的随机密钥。不要把此密钥写进 `index.html` 或提交到仓库。

5. 部署网站和同步接口：

   ```powershell
   pnpm run deploy
   ```

6. 打开部署后得到的 `https://<项目名>.<账号>.workers.dev`：

   - 访客链接不加参数。
   - 主人链接添加 `?role=owner`。
   - 主人在页面的“云端同步密钥”输入框填写第 4 步设置的 `OWNER_SECRET`，密钥只保存在主人当前设备。

### 同步方式

- 主人上传照片时会压缩到适合手机展示的 JPEG，然后写入云端。
- 主人上传音乐会替换之前那首背景音乐。
- 访客打开只读链接后会自动拉取照片；音乐会在访客第一次触摸圣诞树后开始播放，这是 iOS Safari 对自动播放的限制。
- 页面每 30 秒检查一次云端变化。Cloudflare KV 是最终一致性存储，刚上传的内容在其他设备上可能出现短暂延迟。
- 最多保存 8 张照片，单张最多 8 MB；音乐最多 15 MB。

### 本地运行

复制 `.dev.vars.example` 为 `.dev.vars` 并填写测试用主人密钥，然后运行：

```powershell
pnpm run dev
```

单独上传到 GitHub 仓库只会更新静态页面。要使用跨设备同步，网页必须由 Worker 部署，或者通过 `index.html` 中的 `christmas-tree-api` meta 标签连接已经部署的同步接口。

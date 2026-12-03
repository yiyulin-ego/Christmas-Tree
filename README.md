# Christmas Tree

移动端 3D 粒子圣诞树。页面不区分主人和访客，直接读取项目目录中的照片与背景音乐。

新增照片后先运行 `pnpm images` 将 `photos/` 中的 JPG/PNG 转为 WebP，再运行 `pnpm build` 更新 `library.js`。原图会备份到 `.originals/photos`，不会上传到网页。


// 从 GitHub 取回指定提交里的源码文件（用于回滚本轮误改）
const fs = require("fs");
const path = require("path");
const auth = JSON.parse(fs.readFileSync(process.env.USERPROFILE + "/.dsh/.dsh-github-connect/auth.json", "utf8"));
const REF = process.argv[2] || "caaa26b5";
const files = process.argv.slice(3);
(async () => {
  for (const f of files) {
    const res = await fetch(`https://api.github.com/repos/FlowerSea111222/obsidian-video-note-studio/contents/${f}?ref=${REF}`, {
      headers: { Authorization: "Bearer " + auth.token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    });
    const j = await res.json();
    if (!j.content) { console.log("取不到", f, JSON.stringify(j).slice(0, 120)); continue; }
    const buf = Buffer.from(j.content, "base64");
    fs.writeFileSync(path.join(__dirname, "..", f), buf);
    console.log("已恢复", f, buf.length, "字节");
  }
})();

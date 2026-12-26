# 01 · DSH 嵌入与 Cordis Bundle

[课程原文](https://moliq1.github.io/notes/lobsterai-02/) · [六课目录](../README.md)

读入两份补丁，观察基础插件如何保留或停用、配置如何覆盖，以及金融数据服务怎样先于研究插件加载。

在本目录中使用 Node.js 22 或更高版本运行，无需安装依赖。

```bash
node mini-bundle.mjs
```

| 入口 | 通过标志 |
| --- | --- |
| [mini-bundle.mjs](mini-bundle.mjs) | `All 8 bundle checks passed.` |

## 读代码的顺序

1. [package.json](package.json) 按顺序列出两份补丁。
2. [cordis.patch.yml](cordis.patch.yml) 保留第十四节的研究助手练习。[search.patch.yml](search.patch.yml) 和 [my-search-bridge.mjs](plugins/my-search-bridge.mjs) 对应第十节的搜索服务示例。
3. [financial-data.mjs](plugins/financial-data.mjs) 提供虚构数据，[stock-research.mjs](plugins/stock-research.mjs) 通过注入取得服务。把配置中的第一个插件和第二个插件调换顺序，观察依赖如何决定加载顺序。
4. 在 [mini-bundle.mjs](mini-bundle.mjs) 中对照补丁前后的插件和配置。试着移除金融数据插件的配置，观察缺少依赖时如何报错。

原文给出了配置和搜索桥片段。入口脚本、清单和两个研究插件为配套练习新增。解析器仅支持这两份练习使用的固定格式，不适合加载其他 YAML。所有服务都在本地模拟，不启动 Electron 或真实 DSH。

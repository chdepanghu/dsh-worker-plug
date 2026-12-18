/**
 * AI Native 工作台（包名沿用 dsh-requirement-dev-workbench）· 客户端入口（已构建的单文件模块）
 *
 * 形态：自定义整块框架（customFrame: true）。内部左侧是「模块导航」，右侧是当前模块内容，
 * 需要时可展开宿主原生对话并排工作。面板按自身容器宽度重排（不依赖整窗断点）。
 * 记录详情是内容区右侧的分栏：可一键收起、可拖拽/键盘调宽（v4.1.0 起，取代原来的详情弹窗）。
 */
window.__ModuleLoader__.load({
  id: 'dsh-requirement-dev-workbench',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useMemo, useRef, useState } = React

    const API = '/api/requirement-dev-workbench'
    const WORKBENCH_VERSION = '4.5.19'
    const STYLE_ID = 'rdw-business-panel-styles'

    const CSS = `
.rdw-root{display:flex;height:100%;min-height:0;min-width:0;overflow:hidden;background:var(--dsw-alias-bg-base,#16181d);color:var(--dsw-alias-label-primary,#e8eaed);font-size:13px;line-height:1.55;font-family:inherit}
.rdw-root *{box-sizing:border-box}
.rdw-root,.rdw-frame{--rdw-accent:var(--dsw-alias-state-business-primary,var(--dsw-static-deepseek-500,#4176e6))}
.rdw-rail{flex:0 0 128px;display:flex;flex-direction:column;gap:4px;padding:10px 8px;border-right:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09));background:var(--dsw-specific-sidebar-fill,var(--dsw-alias-bg-layer-1,rgba(255,255,255,.03)));overflow:auto}
.rdw-rail-title{font-size:11px;letter-spacing:.04em;color:var(--dsw-alias-label-secondary,#9aa0a6);padding:2px 6px 6px;white-space:normal;overflow-wrap:anywhere}
.rdw-mod{display:flex;align-items:center;gap:8px;padding:7px 8px;border:1px solid transparent;border-radius:8px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;min-height:32px;white-space:normal;overflow-wrap:anywhere;width:100%}
.rdw-mod:hover{background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.06))}
.rdw-mod[aria-current="true"]{background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.08));border-color:var(--dsw-alias-border-l2,rgba(255,255,255,.16))}
.rdw-mod:focus-visible{outline:2px solid var(--rdw-accent,#4c8dff);outline-offset:1px}
.rdw-mod-glyph{flex:0 0 auto;width:18px;text-align:center;font-size:14px}
.rdw-mod-label{min-width:0;overflow-wrap:anywhere}
.rdw-mod-row{display:flex;align-items:center;gap:2px;width:100%}
.rdw-mod-row>.rdw-mod{flex:1 1 auto}
.rdw-mod-edit{flex:0 0 auto;width:22px;height:24px;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary,#9aa0a6);font:inherit;font-size:12px;cursor:pointer;opacity:0}
.rdw-mod-row:hover .rdw-mod-edit,.rdw-mod-edit:focus-visible{opacity:1}
.rdw-mod-edit:hover{background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.08));color:inherit}
.rdw-mod-rename{flex:1 1 auto;min-width:0;padding:6px 8px;border:1px solid var(--rdw-accent,#4c8dff);border-radius:8px;background:var(--dsw-alias-bg-base,#16181d);color:inherit;font:inherit}
/* 侧边栏宽度拖拽条 */
.rdw-rail-resizer{flex:0 0 6px;margin-left:-3px;cursor:col-resize;background:transparent;position:relative;z-index:2}
.rdw-rail-resizer::after{content:'';position:absolute;inset:0 2px;border-radius:2px;background:transparent}
.rdw-rail-resizer:hover::after,.rdw-rail-resizing .rdw-rail-resizer::after{background:var(--rdw-accent,#4c8dff);opacity:.6}
.rdw-rail-resizing{cursor:col-resize;user-select:none}
.rdw-main{flex:1 1 auto;min-width:0;min-height:0;display:flex;flex-direction:column}
.rdw-head{flex:0 0 auto;display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09))}
.rdw-head h2{margin:0;font-size:13.5px;font-weight:600}
.rdw-head .rdw-count{color:var(--dsw-alias-label-secondary,#9aa0a6);font-size:12px}
.rdw-grow{flex:1 1 auto}
.rdw-body{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;overflow:hidden}
.rdw-split{flex:1 1 auto;min-height:0;display:flex;min-width:0}
.rdw-col{min-width:0;min-height:0;display:flex;flex-direction:column}
.rdw-col-list{flex:1 1 auto;min-width:0;border-right:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09))}
.rdw-col-detail{flex:1 1 auto}
.rdw-split.has-detail .rdw-col-list{flex:1 1 auto}
.rdw-col-detail.is-sized{flex:0 0 var(--rdw-detail-w,420px);min-width:0;border-left:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09));padding-left:12px}
.rdw-split.has-detail .rdw-col-detail.is-sized{max-width:calc(100% - 120px)}
.rdw-pane-resizer{flex:0 0 16px;margin-left:-8px;cursor:col-resize;background:transparent;position:relative;z-index:3;touch-action:none;user-select:none}
/* 宽命中区里保留清晰细线：界面窄或高 DPI 时不必精准点 2px 的边。 */
.rdw-pane-resizer::after{content:'';position:absolute;inset:0 6px;border-radius:2px;background:var(--dsw-alias-border-l1,rgba(255,255,255,.2))}
.rdw-pane-resizer:hover::after,.rdw-pane-resizer.is-active::after,.rdw-pane-resizing .rdw-pane-resizer::after{background:var(--rdw-accent,#4c8dff);opacity:.75}
.rdw-pane-resizing{cursor:col-resize;user-select:none}
.rdw-split.is-detail-full .rdw-col-list{display:none}
.rdw-split.is-detail-full .rdw-col-detail.is-sized{flex:1 1 auto;width:auto;border-left:none;padding-left:0}
/* 收起详情栏：列表占满内容区，右侧对话照用；选中的记录不因此取消。 */
.rdw-split.is-detail-collapsed .rdw-col-list{flex:1 1 100%}
.rdw-scroll{flex:1 1 auto;min-height:0;overflow:auto;padding:10px 12px}
.rdw-stack{flex:1 1 auto;min-height:0;display:flex;flex-direction:column}
.rdw-item{display:flex;flex-direction:column;gap:4px;width:100%;text-align:left;font:inherit;color:inherit;background:transparent;border:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09));border-radius:8px;padding:8px 10px;margin-bottom:8px;cursor:pointer;min-height:44px}
.rdw-item:hover{background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.06))}
.rdw-item[aria-current="true"]{border-color:var(--rdw-accent,#4c8dff)}
.rdw-item:focus-visible{outline:2px solid var(--rdw-accent,#4c8dff);outline-offset:1px}
.rdw-item-title{font-weight:600;overflow-wrap:anywhere}
.rdw-meta{display:flex;flex-wrap:wrap;gap:6px;align-items:center;color:var(--dsw-alias-label-secondary,#9aa0a6);font-size:12px;min-width:0}
.rdw-chip{border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.2));border-radius:999px;padding:1px 8px;font-size:11.5px;white-space:normal;overflow-wrap:anywhere;max-width:100%}
.rdw-chip.ok{color:var(--dsw-alias-state-success-primary,#3ecf8e);border-color:currentColor}
.rdw-chip.warn{color:var(--dsw-alias-state-warn-primary,#e2b341);border-color:currentColor}
.rdw-chip.err{color:var(--dsw-alias-state-error-primary,#ef6b6b);border-color:currentColor}
.rdw-btn{font:inherit;color:inherit;background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.07));border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.18));border-radius:7px;padding:5px 10px;cursor:pointer;min-height:28px;white-space:nowrap}
.rdw-btn:hover{background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.12))}
.rdw-btn:disabled{opacity:.5;cursor:not-allowed}
.rdw-btn:focus-visible{outline:2px solid var(--rdw-accent,#4c8dff);outline-offset:1px}
.rdw-btn.primary{border-color:var(--rdw-accent,#4c8dff);color:var(--rdw-accent,#8fb6ff)}
.rdw-link{background:none;border:none;color:var(--rdw-accent,#8fb6ff);cursor:pointer;font:inherit;padding:0;text-decoration:underline}
.rdw-link:focus-visible{outline:2px solid var(--rdw-accent,#4c8dff);outline-offset:1px}
.rdw-input,.rdw-textarea{font:inherit;color:inherit;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.04));border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.18));border-radius:7px;padding:6px 8px;width:100%;min-width:0}
.rdw-input:focus,.rdw-textarea:focus{outline:2px solid var(--rdw-accent,#4c8dff);outline-offset:1px}
.rdw-textarea{min-height:132px;resize:vertical;white-space:pre-wrap;overflow-wrap:anywhere;font-family:ui-monospace,Consolas,monospace;font-size:12px}
.rdw-field{display:flex;flex-direction:column;gap:4px;margin-bottom:10px}
.rdw-field label{font-size:12px;color:var(--dsw-alias-label-secondary,#9aa0a6)}
.rdw-note{color:var(--dsw-alias-label-secondary,#9aa0a6);font-size:12px;overflow-wrap:anywhere}
.rdw-card{border:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09));border-radius:10px;padding:12px;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.03));overflow-wrap:anywhere}
.rdw-card h3{margin:0 0 8px;font-size:13px}
.rdw-kv{display:grid;grid-template-columns:minmax(72px,26%) 1fr;gap:4px 10px;margin:0}
.rdw-kv dt{color:var(--dsw-alias-label-secondary,#9aa0a6);font-size:12px;overflow-wrap:anywhere}
.rdw-kv dd{margin:0;overflow-wrap:anywhere;white-space:pre-wrap}
.rdw-error{border:1px solid var(--dsw-alias-state-error-primary,#ef6b6b);border-radius:8px;padding:10px;background:rgba(239,107,107,.08);overflow-wrap:anywhere}
.rdw-empty{padding:18px 4px;color:var(--dsw-alias-label-secondary,#9aa0a6);text-align:center;overflow-wrap:anywhere}
.rdw-pre{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;font-family:ui-monospace,Consolas,monospace;font-size:12px}
.rdw-toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px}
.rdw-toolbar .rdw-input{flex:1 1 150px;width:auto}
.rdw-narrow .rdw-rail{flex:0 0 auto;flex-direction:row;flex-wrap:wrap;align-items:center;border-right:none;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09));padding:8px}
.rdw-narrow .rdw-rail-title{width:100%}
.rdw-narrow .rdw-mod{width:auto;flex:0 1 auto}
.rdw-seg{display:inline-flex;gap:4px;flex-wrap:wrap}
.rdw-seg .rdw-btn[aria-pressed="true"]{background:var(--rdw-accent,#4176e6);color:var(--dsw-alias-label-primary-foreground,#fff);border-color:transparent;font-weight:600}
.rdw-tablewrap{overflow:auto;border:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09));border-radius:10px;max-height:58vh}
/* 汇总清单「占满页面」：scroll 变纵向 flex，表格区撑满剩余高度（点击模块后的详情页用） */
.rdw-scroll.is-fill{display:flex;flex-direction:column}
.rdw-scroll.is-fill .rdw-tablewrap.is-fill{flex:1 1 auto;min-height:0;max-height:none}
.rdw-table{border-collapse:collapse;width:100%;font-size:12.5px}
.rdw-table th,.rdw-table td{border-bottom:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09));padding:6px 9px;text-align:left;vertical-align:top;max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rdw-table th{position:sticky;top:0;background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.07));z-index:1;font-weight:600;white-space:nowrap}
.rdw-table tbody tr{cursor:pointer}
.rdw-table tbody tr:hover{background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.04))}
.rdw-table tbody tr.is-selected{background:rgba(143,182,255,.14)}
.rdw-board{display:flex;flex-direction:column;gap:12px}
.rdw-module{border:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09));border-radius:10px;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.03));padding:8px;transition:border-color .12s,background .12s}
.rdw-module.is-drop{border-color:var(--rdw-accent,#8fb6ff);background:rgba(143,182,255,.10)}
.rdw-module-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:2px 4px 8px;cursor:grab}
.rdw-module-head strong{overflow-wrap:anywhere}
.rdw-handle{color:var(--dsw-alias-label-secondary,#9aa0a6);cursor:grab;font-size:13px}
.rdw-cards{display:grid;grid-template-columns:repeat(auto-fill,216px);gap:8px}
.rdw-kcard{position:relative;border:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09));border-radius:9px;background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.04));padding:9px 10px;cursor:grab;display:flex;flex-direction:column;gap:6px;height:152px;width:216px;overflow:hidden}
.rdw-kcard:hover{border-color:var(--dsw-alias-border-l2,rgba(255,255,255,.2))}
.rdw-kcard.is-selected{border-color:var(--rdw-accent,#8fb6ff);box-shadow:0 0 0 1px rgba(143,182,255,.5)}
.rdw-kcard.is-dragging{opacity:.45}
.rdw-kcard-summary{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
/* 卡片正文：配置好的字段一行一个（标签 + 值），值超出省略 */
.rdw-card-fields{display:flex;flex-direction:column;gap:3px;min-height:0;overflow:hidden;border-top:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.08));padding-top:6px}
.rdw-card-field{display:flex;align-items:baseline;gap:6px;font-size:12px;line-height:17px;min-width:0}
.rdw-card-field-label{flex:0 0 58px;color:var(--dsw-alias-label-secondary,#9aa0a6);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rdw-card-field-value{flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
/* 固定长宽 + 超出省略：标题两行、摘要两行、角标压右上角 */
.rdw-kcard .rdw-item-title{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;padding-right:60px;font-weight:600}
.rdw-kcard .rdw-meta{flex-wrap:nowrap;overflow:hidden;white-space:nowrap;min-height:18px}
.rdw-kcard .rdw-note{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.rdw-kcard-badge{position:absolute;top:7px;right:7px;display:inline-flex;align-items:center;gap:3px;font-size:11px;line-height:16px;padding:0 6px;border-radius:9px;border:1px solid transparent;background:rgba(255,255,255,.10);color:var(--dsw-alias-label-primary,#e8eaed);cursor:pointer}
.rdw-kcard-badge::before{content:'';width:6px;height:6px;border-radius:50%;background:currentColor;opacity:.9}
.rdw-kcard-badge.tone-handed{color:#9aa0a6;border-color:rgba(154,160,166,.45)}
.rdw-kcard-badge.tone-active{color:#7fb3ff;border-color:rgba(127,179,255,.5)}
.rdw-kcard-badge.tone-done{color:#5fd0a0;border-color:rgba(95,208,160,.5)}
.rdw-kcard-badge.tone-blocked{color:#ef6b6b;border-color:rgba(239,107,107,.5)}
.rdw-kcard-badge b{font-weight:600}
/* 详情弹窗 */
.rdw-mask{position:fixed;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(0,0,0,.55)}
.rdw-modal{width:min(760px,94vw);max-height:86vh;overflow:auto;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));border-radius:12px;background:var(--dsw-alias-bg-base,#16181d);color:var(--dsw-alias-label-primary,#e8eaed);padding:14px;box-shadow:0 18px 48px rgba(0,0,0,.45)}
.rdw-modal-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px}
.rdw-modal-head strong{overflow-wrap:anywhere}
/* 更新日志弹窗：一个版本一块，当前版本加左侧标记 */
.rdw-changelog{display:flex;flex-direction:column;gap:2px;overflow-wrap:anywhere}
.rdw-cl-section{padding:8px 0 10px;border-top:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09))}
.rdw-cl-section:first-child{border-top:none;padding-top:2px}
.rdw-cl-section.is-current{background:color-mix(in srgb,var(--rdw-accent,#3b82f6) 8%,transparent);margin:0 -8px;padding:8px;border-radius:8px}
.rdw-cl-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;margin-bottom:4px}
.rdw-cl-head strong{font-size:13px}
.rdw-cl-tag{font-size:10.5px;padding:1px 6px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.2));color:var(--dsw-alias-label-secondary,#a8b0bd)}
.rdw-cl-items{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:3px;font-size:12.5px;line-height:1.55}
.rdw-cl-items li>code{font-size:11.5px}
.rdw-modal .rdw-field{flex-direction:row;align-items:baseline;gap:8px;margin-bottom:6px}
.rdw-field-label{flex:0 0 56px;font-size:12px;color:var(--dsw-alias-label-secondary,#9aa0a6)}
.rdw-field-value{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}
.rdw-btn.is-primary{border-color:var(--rdw-accent,#8fb6ff);background:rgba(143,182,255,.16)}
.rdw-detailwrap{margin-top:12px;border-top:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09));padding-top:10px}
.rdw-detail{display:flex;flex-direction:column;gap:2px}
.rdw-detail h3{overflow-wrap:anywhere}
.rdw-config{margin-bottom:12px}
.rdw-cfg-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px}
.rdw-checks{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.rdw-checkrow{display:inline-flex;align-items:center;gap:5px;font-size:12px;padding:2px 6px;border:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09));border-radius:6px;cursor:pointer;max-width:100%}
.rdw-filterrow{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:8px;padding:6px;border:1px dashed var(--dsw-alias-border-l1,rgba(255,255,255,.12));border-radius:8px}
.rdw-filterrow>.rdw-input{flex:0 1 150px;width:auto}
/* 调用日志筛选器：铺满整行、等宽自适应，不用内容撑开（避免宽度来回跳） */
.rdw-logfilters{display:flex;flex-wrap:wrap;gap:12px 14px;align-items:flex-start;width:100%}
.rdw-logfilters .rdw-logf{display:flex;flex-direction:column;gap:5px;flex:1 1 150px;min-width:0}
.rdw-logfilters .rdw-logf>span{font-size:12px;line-height:1.2;color:var(--dsw-alias-label-secondary,#9aa0a6)}
.rdw-logfilters input,.rdw-logfilters select{width:100%;min-width:0;box-sizing:border-box}
.rdw-logfilters .rdw-logf-wide{flex:2 1 220px}
.rdw-logfilters .rdw-logf-multi{flex:1.4 1 200px}
.rdw-logfilters .rdw-logf-actions{flex:0 0 auto;margin-left:auto;display:flex;gap:8px;justify-content:flex-end;align-items:center;flex-wrap:wrap}
.rdw-chips{display:flex;flex-wrap:wrap;gap:6px;min-height:28px;align-items:center}
.rdw-chip{border:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.18));border-radius:999px;padding:3px 11px;font-size:12px;line-height:1.4;cursor:pointer;background:transparent;color:var(--dsw-alias-label-secondary,#9aa0a6);white-space:nowrap;transition:background .12s,color .12s,border-color .12s}
.rdw-chip:hover{background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.06))}
.rdw-chip.is-on{background:var(--rdw-accent,#4176e6);border-color:var(--rdw-accent,#4176e6);color:#fff}
.rdw-mod-add{opacity:.75}
.rdw-mod-add:hover{opacity:1}
.rdw-tablecard{margin-bottom:10px}
.rdw-bar{height:8px;border-radius:99px;background:var(--dsw-alias-bg-layer-3,rgba(255,255,255,.10));overflow:hidden}
.rdw-bar>i{display:block;height:100%;background:var(--rdw-accent,#8fb6ff);border-radius:99px;transition:width .2s}
.rdw-barrow{display:flex;align-items:center;gap:8px;margin-top:6px}
.rdw-barlabel{flex:0 0 120px;font-size:12px;color:var(--dsw-alias-label-secondary,#9aa0a6);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rdw-barrow .rdw-bar{flex:1}
.rdw-buckets{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.rdw-progress{display:flex;flex-direction:column;gap:4px}
.rdw-samplelist{margin:8px 0 0;padding-left:18px;font-size:12.5px;color:var(--dsw-alias-label-secondary,#c9ced6)}
.rdw-samplelist li{margin-bottom:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rdw-sample-title{color:var(--dsw-alias-label-primary,#e8eaed)}
.rdw-runrow{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:7px 9px;border:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09));border-radius:8px;margin-bottom:6px}
.rdw-runrow strong{overflow-wrap:anywhere}
/* WeKnora 知识同步：勾选区 + 配置小节 */
.rdw-weknora-checks{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09));border-radius:8px;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.02))}
.rdw-weknora-section{display:flex;flex-direction:column;gap:6px;margin-top:6px}
.rdw-weknora-section .rdw-field{margin-bottom:4px}
.rdw-weknora-section .rdw-preview{border:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09));border-radius:8px;padding:8px;background:var(--dsw-alias-bg-base,#16181d)}
.rdw-weknora-pending{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:6px 0;padding:8px 10px;border:1px solid var(--dsw-alias-state-business-primary,rgba(65,118,230,.5));border-radius:8px;background:var(--dsw-alias-bg-layer-1,rgba(65,118,230,.08));font-size:12px;color:var(--dsw-alias-label-primary,#e8eaed)}
.rdw-md-preview{color:var(--dsw-alias-label-primary,#e8eaed)}
.rdw-md-preview .rdw-md-h{margin:10px 0 6px;font-weight:600;line-height:1.3}
.rdw-md-preview h1.rdw-md-h{font-size:20px}
.rdw-md-preview h2.rdw-md-h{font-size:17px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09));padding-bottom:4px}
.rdw-md-preview h3.rdw-md-h{font-size:15px}
.rdw-md-preview .rdw-md-p{margin:4px 0}
.rdw-md-preview .rdw-md-table{border-collapse:collapse;width:100%;margin:8px 0;font-size:12px}
.rdw-md-preview .rdw-md-table th,.rdw-md-preview .rdw-md-table td{border:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.15));padding:5px 8px;text-align:left;vertical-align:top}
.rdw-md-preview .rdw-md-table th{background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.05));font-weight:600}
.rdw-md-preview .rdw-md-ul,.rdw-md-preview .rdw-md-ol{margin:6px 0;padding-left:22px}
.rdw-md-preview .rdw-md-ul li,.rdw-md-preview .rdw-md-ol li{margin:2px 0}
.rdw-md-preview .rdw-md-quote{margin:8px 0;padding:4px 12px;border-left:3px solid var(--dsw-alias-border-l1,rgba(255,255,255,.2));color:var(--dsw-alias-label-secondary,#b8bcc4)}
.rdw-md-preview .rdw-md-pre{background:var(--dsw-alias-bg-base,#0f1115);border:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.1));border-radius:6px;padding:8px 10px;overflow:auto;font-size:12px;margin:8px 0}
.rdw-md-preview code{background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.08));border-radius:4px;padding:1px 4px;font-size:.92em}
.rdw-md-preview .rdw-md-pre code{background:none;padding:0}
.rdw-md-preview .rdw-md-hr{border:none;border-top:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.12));margin:10px 0}
.rdw-md-preview a{color:var(--dsw-alias-state-business-primary,#4176e6);text-decoration:none}

/* ---- 自定义框架（customFrame）：自己的顶栏 + 左侧导航 + 右侧内容 + 可选原生对话 ---- */
.rdw-frame{display:flex;flex-direction:column;flex:1 1 auto;width:100%;min-height:0;min-width:0;overflow:hidden;background:var(--dsw-alias-bg-base,#16181d);color:var(--dsw-alias-label-primary,#e8eaed);font-size:13px;line-height:1.55;font-family:inherit}
.rdw-frame *{box-sizing:border-box}
.rdw-hostbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 12px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09));flex:0 0 auto;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.02))}
.rdw-frame-body{display:flex;flex:1 1 auto;min-height:0;min-width:0;overflow:hidden}
.rdw-business-host{position:relative;display:flex;min-width:0;min-height:0;overflow:hidden}
.rdw-chatwrap{flex-direction:column;min-width:0;min-height:0;overflow:hidden;border-left:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09))}
.rdw-rail{overflow-y:auto}
.rdw-rail-foot{margin-top:auto;display:flex;flex-direction:column;gap:4px;padding-top:8px;border-top:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09))}
.rdw-narrow .rdw-root{flex-direction:column}
/* 「上下排」是显式选择（.is-stacked），不再跟窗口宽度联动 —— 窄窗口自动上下排会让宽度根本没法调。
   竖杠负责并排拖宽度、横杠负责上下排拖高度，由 .is-stacked 二选一。 */
.rdw-split.is-stacked{flex-direction:column}
.rdw-split.is-stacked .rdw-col-list{flex:1 1 auto;max-height:none;border-right:none;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09))}
.rdw-split.is-stacked .rdw-pane-resizer{display:none}
.rdw-split.is-stacked .rdw-pane-resizer-v{display:block}
.rdw-split.is-stacked .rdw-col-detail.is-sized{flex:0 0 var(--rdw-detail-h,280px);max-height:none;border-left:none;border-top:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09));padding-left:0;padding-top:10px}
.rdw-split.is-stacked.is-detail-full .rdw-col-detail.is-sized{flex:1 1 auto}
.rdw-pane-resizer-v{display:none;flex:0 0 10px;margin-top:-5px;cursor:row-resize;background:transparent;position:relative;z-index:2}
.rdw-pane-resizer-v::after{content:'';position:absolute;inset:3px 0;border-radius:2px;background:var(--dsw-alias-border-l1,rgba(255,255,255,.14))}
.rdw-pane-resizer-v:hover::after,.rdw-pane-resizer-v.is-active::after,.rdw-pane-resizing .rdw-pane-resizer-v::after{background:var(--rdw-accent,#4c8dff);opacity:.6}
/* 调宽度那一组按钮在上下排时没意义，换成调高度的那一组 */
.rdw-detail-heightctl{display:none}
.rdw-split.is-stacked .rdw-detail-widthctl{display:none}
.rdw-split.is-stacked .rdw-detail-heightctl{display:inline-flex}
/* 项目开发：任务 + AI 进度一行一条 */
.rdw-devlist{display:flex;flex-direction:column;gap:4px}
.rdw-devrow{display:flex;align-items:center;gap:8px;padding:6px 9px;border:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09));border-radius:8px;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.03));cursor:pointer;font-size:12.5px}
.rdw-devrow:hover{background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.07))}
.rdw-devcell{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
/* 技能与规范：来源分组可收缩/展开 */
.rdw-group{display:flex;align-items:center;gap:6px;width:100%;margin:0 0 6px;padding:4px 6px;font:inherit;font-size:12px;color:var(--dsw-alias-label-secondary,#9aa0a6);background:transparent;border:1px solid transparent;border-radius:7px;cursor:pointer;text-align:left}
.rdw-group:hover{background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.05));color:inherit}
.rdw-group:focus-visible{outline:2px solid var(--rdw-accent,#4c8dff);outline-offset:1px}
.rdw-group-caret{flex:0 0 auto;font-size:10px;opacity:.85}
.rdw-group-title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.rdw-group-count{flex:0 0 auto;font-size:11px;opacity:.8}
.rdw-group.is-collapsed{color:var(--dsw-alias-label-secondary,#9aa0a6)}
/* 对话输入框「＋ 专家」入口（挂在宿主 slot 上，自身不占整行） */
.rdw-expert-entry{position:relative;display:inline-flex;align-items:center;min-width:0}
.rdw-expert-entry-btn{display:inline-flex;align-items:center;gap:4px;max-width:220px;padding:3px 9px;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));border-radius:999px;background:transparent;color:var(--dsw-alias-label-secondary,#9aa0a6);font:inherit;font-size:12px;line-height:1.5;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rdw-expert-entry-btn:hover{color:inherit;background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.08))}
.rdw-expert-entry-btn:focus-visible{outline:2px solid var(--rdw-accent,#4c8dff);outline-offset:1px}
.rdw-expert-pop{position:absolute;bottom:calc(100% + 6px);left:0;z-index:60;width:320px;max-width:min(86vw,320px);max-height:56vh;display:flex;flex-direction:column;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));border-radius:10px;background:var(--dsw-alias-bg-layer-1,#1f2229);box-shadow:0 10px 30px rgba(0,0,0,.38);overflow:hidden}
.rdw-expert-pop-head{padding:9px 10px;font-size:12px;font-weight:600;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.1))}
.rdw-expert-pop-body{flex:1 1 auto;min-height:0;overflow:auto;padding:6px}
.rdw-expert-pop-group{padding:8px 8px 4px;font-size:11px;letter-spacing:.03em;color:var(--dsw-alias-label-secondary,#9aa0a6)}
.rdw-expert-option{display:flex;flex-direction:column;gap:2px;width:100%;padding:7px 8px;border:1px solid transparent;border-radius:8px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.rdw-expert-option:hover{background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.08))}
.rdw-expert-option.is-current{border-color:var(--rdw-accent,#4c8dff)}
.rdw-expert-option:focus-visible{outline:2px solid var(--rdw-accent,#4c8dff);outline-offset:1px}
.rdw-expert-option-title{font-size:11px;color:var(--dsw-alias-label-secondary,#9aa0a6);overflow-wrap:anywhere}
.rdw-expert-option:nth-child(n) .rdw-expert-option-title{color:inherit;font-size:12px}
.rdw-expert-option-note{font-size:11px;line-height:1.45;color:var(--dsw-alias-label-secondary,#9aa0a6);overflow-wrap:anywhere}
.rdw-expert-pop-foot{padding:8px 10px;font-size:11px;line-height:1.5;border-top:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.1));color:var(--dsw-alias-label-secondary,#9aa0a6)}
.rdw-expert-pop-foot.is-error{color:var(--dsw-alias-label-danger,#ff6b6b)}
/* ---- v4：AI 全流程（专家团流水线）与飞书文档 ---- */
.rdw-picker{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.rdw-picker>label{font-size:12px;color:var(--dsw-alias-label-secondary,#9aa0a6);white-space:nowrap}
.rdw-select{font:inherit;color:inherit;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.04));border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.18));border-radius:7px;padding:5px 8px;min-width:0;max-width:100%;flex:1 1 200px}
.rdw-select:focus{outline:2px solid var(--rdw-accent,#4c8dff);outline-offset:1px}
.rdw-stage{display:flex;flex-wrap:wrap;align-items:flex-start;gap:8px;padding:9px 10px;border:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09));border-radius:9px;margin-bottom:8px}
.rdw-stage-main{display:flex;flex-direction:column;gap:3px;min-width:0;flex:1 1 200px}
.rdw-stage-name{font-weight:600;overflow-wrap:anywhere}
.rdw-stage-actions{display:flex;flex-wrap:wrap;gap:6px;align-items:center;flex:0 1 auto}
.rdw-stage-note{display:flex;flex-wrap:wrap;gap:6px;align-items:center;width:100%}
.rdw-stage-note>.rdw-input{flex:1 1 200px;width:auto;min-width:0}
/* v4.2 阶段凭据：一行一条凭据、贴凭据的输入区、以及「验收标准不可判定」的黄条 */
.rdw-ev-list{width:100%;display:flex;flex-direction:column;gap:3px;margin-top:5px}
.rdw-ev-item{display:flex;gap:6px;align-items:flex-start;font-size:12px;color:var(--dsw-alias-label-secondary,#9aa0a6);min-width:0}
.rdw-ev-kind{flex:0 0 auto;padding:0 5px;border-radius:4px;background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.08));color:var(--dsw-alias-label-primary,#e8eaed);font-size:11px;line-height:18px}
.rdw-ev-text{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rdw-ev-add{width:100%;display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:5px}
.rdw-ev-add>.rdw-input{flex:1 1 220px;width:auto;min-width:0}
.rdw-ev-add>.rdw-select{flex:0 1 auto;max-width:220px}
.rdw-ev-warn{width:100%;margin-top:5px;padding:6px 8px;border-radius:7px;font-size:12px;line-height:1.5;background:rgba(255,196,0,.08);border:1px solid rgba(255,196,0,.28);color:var(--dsw-alias-label-secondary,#c8cbd0)}
.rdw-ev-warn strong{color:var(--dsw-alias-label-primary,#e8eaed);font-weight:600}
.rdw-btn.tiny{padding:1px 6px;font-size:11px;line-height:16px}
.rdw-docbody{white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;font-size:12.5px;line-height:1.6;margin:0}

`

    function ensureStyles() {
      if (typeof document === 'undefined') return
      if (document.getElementById(STYLE_ID)) return
      const style = document.createElement('style')
      style.id = STYLE_ID
      style.textContent = CSS
      document.head.appendChild(style)
    }

    /** Windows 上外壳带自定义标题栏时要给顶栏留出拖拽区高度（参考 SEO/GEO 工作台的做法）。 */
    function hasWindowsTitlebar() {
      try {
        return typeof document !== 'undefined' && Boolean(document.body?.classList?.contains('dsh-desktop-windows-titlebar-layout'))
      } catch {
        return false
      }
    }

    async function api(path, options) {
      const response = await fetch(`${API}${path}`, {
        headers: { 'content-type': 'application/json' },
        ...options,
      })
      const text = await response.text()
      let payload = {}
      try {
        payload = text ? JSON.parse(text) : {}
      } catch {
        payload = { error: text.slice(0, 400) }
      }
      if (!response.ok) throw Object.assign(new Error(payload.error || `请求失败（${response.status}）`), { payload })
      return payload
    }

    /**
     * 工作台设置变了，通知同一窗口里的其它组件。
     *
     * 「对话输入框的 ＋ 专家」和工作台是同一个 bundle 里的两个独立组件实例：
     * 在工作台里选了专家，输入框那个入口的按钮和面板并不知道，会一直显示旧角色，
     * 直到它自己重新读一次。这里用一个自定义事件把它们串起来（同窗口、不需宿主支持）。
     */
    const SETTINGS_EVENT = 'rdw:settings-changed'
    function notifySettingsChanged(patch) {
      try {
        if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return
        if (typeof CustomEvent !== 'function') return
        window.dispatchEvent(new CustomEvent(SETTINGS_EVENT, { detail: patch ?? {} }))
      } catch {
        /* 只是通知，失败不影响保存本身 */
      }
    }

    /**
     * 界面自检上报（best-effort，失败不影响用）：把详情分栏的真实几何报给本机服务端，
     * 排障时直接读 GET /ui/metrics 就能看到「内容区多宽、拖拽条在不在、按了几次」。
     */
    let lastMetricsAt = 0
    function reportMetrics(payload) {
      try {
        if (typeof fetch !== 'function') return
        const now = Date.now()
        if (now - lastMetricsAt < 1200) return
        lastMetricsAt = now
        void fetch(`${API}/ui/metrics`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        }).catch(() => {})
      } catch {
        /* 上报失败就算了 */
      }
    }

    /** 拖拽会话（宽度/高度共用）：按下 → 移动 → 松开这段逻辑不依赖宿主，纯函数好自测。 */
    function createDragSession(options) {
      const { axis, sign, startCoord, startValue, clamp, apply, commit, source, target, pointerId, onEnd } = options
      let latest = clamp(startValue)
      let done = false
      apply(latest)
      const listeners = ['pointermove', 'pointerup', 'pointercancel', 'mousemove', 'mouseup']
      const detach = () => {
        if (source?.removeEventListener) for (const type of listeners) source.removeEventListener(type, onEvent, true)
      }
      const finish = () => {
        if (done) return
        done = true
        detach()
        try {
          if (pointerId !== null && target?.releasePointerCapture) target.releasePointerCapture(pointerId)
        } catch {
          /* 指针已经没了就算了 */
        }
        if (latest !== clamp(startValue)) commit(latest)
        onEnd?.()
      }
      const onEvent = (event) => {
        if (done) return
        const type = String(event?.type ?? '')
        if (type === 'pointerup' || type === 'mouseup' || type === 'pointercancel') return finish()
        const coord = axis === 'x' ? Number(event?.clientX) : Number(event?.clientY)
        if (!Number.isFinite(coord)) return
        // 关键：拖动算出来的原始值可能是 0（甚至负数），而 0 在配置语义里是「没配过，用默认 420」
        // —— 直接用会把「拖到最窄」变成「跳到最宽」。这里先压到 ≥1，再交给 clamp 落到最小宽度。
        latest = clamp(Math.max(1, startValue + sign * (coord - startCoord)))
        apply(latest)
      }
      if (source?.addEventListener) for (const type of listeners) source.addEventListener(type, onEvent, true)
      // 指针捕获：光标拖出窗口/离开元素也照样收得到事件（宿主吞 mousemove 时的保命手段）
      try {
        if (pointerId !== null && target?.setPointerCapture) target.setPointerCapture(pointerId)
      } catch {
        /* 拿不到就算了，window 上的捕获监听还在 */
      }
      return { move: onEvent, finish, isActive: () => !done, value: () => latest }
    }

    /** 按业务容器的实际宽度切换紧凑形态，而不是按整窗宽度。 */
    function useContainerWidth() {
      const ref = useRef(null)
      const [width, setWidth] = useState(720)
      useEffect(() => {
        const node = ref.current
        if (!node || typeof node.getBoundingClientRect !== 'function') return undefined
        const measure = () => setWidth(node.getBoundingClientRect().width || 0)
        measure()
        if (typeof ResizeObserver === 'undefined') {
          if (typeof window === 'undefined') return undefined
          window.addEventListener('resize', measure)
          return () => window.removeEventListener('resize', measure)
        }
        const observer = new ResizeObserver(measure)
        observer.observe(node)
        return () => observer.disconnect()
      }, [])
      return [ref, width]
    }

    /** 同时量宽和高：详情分栏左右并排时拖宽度，上下排时拖高度。
     *  用「回调 ref」而不是 useEffect + ref.current —— 首次渲染时节点可能还没挂上/还没排版，
     *  旧写法会把 0×0 量成真实尺寸存下来（排障时真看到 splitWidth:0），之后所有夹取都退到默认值。 */
    function useContainerSize() {
      const nodeRef = useRef(null)
      const observerRef = useRef(null)
      const fallbackCleanupRef = useRef(null)
      const [size, setSize] = useState({ width: 720, height: 0 })
      const setRef = useCallback((node) => {
        if (observerRef.current) {
          try {
            observerRef.current.disconnect()
          } catch {
            /* 忽略 */
          }
          observerRef.current = null
        }
        if (fallbackCleanupRef.current) {
          fallbackCleanupRef.current()
          fallbackCleanupRef.current = null
        }
        nodeRef.current = node
        if (!node || typeof node.getBoundingClientRect !== 'function') return
        const measure = () => {
          const target = nodeRef.current
          if (!target || typeof target.getBoundingClientRect !== 'function') return
          const rect = target.getBoundingClientRect()
          const width = Math.round(rect.width)
          const height = Math.round(rect.height)
          // 0×0 只可能是「还没排版 / 被隐藏」，不能当成真实尺寸
          if (width <= 0 && height <= 0) return
          setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }))
        }
        measure()
        if (typeof ResizeObserver !== 'undefined') {
          try {
            observerRef.current = new ResizeObserver(measure)
            observerRef.current.observe(node)
          } catch {
            /* 观察不上就靠拖动时现场量 */
          }
        } else if (typeof window !== 'undefined') {
          window.addEventListener('resize', measure)
          fallbackCleanupRef.current = () => window.removeEventListener('resize', measure)
        }
      }, [])
      return [setRef, nodeRef, size.width, size.height]
    }

    function Field({ label, value, placeholder, onChange, textarea }) {
      return h(
        'div',
        { className: 'rdw-field' },
        h('label', null, label),
        textarea
          ? h('textarea', { className: 'rdw-textarea', value: value ?? '', placeholder, onChange: (event) => onChange(event.target.value), spellCheck: false })
          : h('input', { className: 'rdw-input', value: value ?? '', placeholder, onChange: (event) => onChange(event.target.value), spellCheck: false }),
      )
    }

    function Chip({ tone, children }) {
      return h('span', { className: `rdw-chip${tone ? ` ${tone}` : ''}` }, children)
    }

    function statusTone(status) {
      const text = String(status ?? '')
      if (!text) return ''
      if (/完成|已发|done|closed|merged|已上/i.test(text)) return 'ok'
      if (/开发中|进行|doing|in ?progress|测试/i.test(text)) return 'warn'
      if (/阻塞|挂起|blocked|拒绝|reject|失败/i.test(text)) return 'err'
      return ''
    }

    /** 进度口径：「已完成/通过」算完成，「开发中/联调中」算进行中。 */
    const DONE_WORDS = ['已完成', '通过', '已验收', '已合并', 'done', 'closed']
    const ACTIVE_WORDS = ['开发中', '联调中', '评审中', '进行中', '已领取', 'in progress']

    function summarizeBuckets(items, field) {
      const buckets = new Map()
      for (const item of items) {
        const value = String(item.fields?.[field] ?? '').trim() || '（未填写）'
        buckets.set(value, (buckets.get(value) ?? 0) + 1)
      }
      const list = [...buckets.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count)
      const sumOf = (words) =>
        list.filter((entry) => words.some((word) => entry.value.toLowerCase().includes(word.toLowerCase()))).reduce((sum, entry) => sum + entry.count, 0)
      const done = sumOf(DONE_WORDS)
      const active = sumOf(ACTIVE_WORDS)
      const total = items.length
      return { field, buckets: list, done, active, todo: Math.max(0, total - done - active), total, percent: total ? Math.round((done / total) * 100) : 0 }
    }

    const RUN_STATUS = [
      { id: 'handed-off', label: '已交付' },
      { id: 'in-progress', label: '进行中' },
      { id: 'done', label: '已完成' },
      { id: 'blocked', label: '受阻' },
    ]

    const RUN_LABEL = Object.fromEntries(RUN_STATUS.map((entry) => [entry.id, entry.label]))

    const RUN_TONE = { 'handed-off': 'handed', 'in-progress': 'active', done: 'done', blocked: 'blocked' }

    /** 一条需求/任务的执行记录汇总：最新状态 + 次数（卡片角标用）。 */
    function runBadge(item, runs) {
      const mine = (runs ?? []).filter(
        (run) =>
          run &&
          ((run.recordId && item?.id && run.recordId === item.id) || (!run.recordId && run.title && item?.title && run.title === item.title)),
      )
      if (!mine.length) return null
      const latest = [...mine].sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')))[0]
      const status = RUN_LABEL[latest.status] ? latest.status : 'handed-off'
      // 同一条任务只有一条记录（重复生成只更新它），所以次数取记录里的 generated；
      // 万一拿到的是老的重复行，就用行数兜底。
      const count = Math.max(mine.length, Number(latest.generated ?? 1) || 1)
      return { status, label: RUN_LABEL[status], count, at: latest.at, tone: RUN_TONE[status], note: latest.note ?? '' }
    }

    /**
     * 轻量 Markdown → HTML（够用即可，不引第三方库）：标题、表格、有序/无序列表、
     * 代码块、引用、分隔线、粗体/斜体/行内代码/链接。用于沉淀文档的「预览」渲染。
     * 纯函数，可直测。所有原文先做 HTML 转义，避免注入。
     */
    function renderMarkdownToHtml(md) {
      const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      const inline = (s) => esc(s)
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
        .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
      const lines = String(md ?? '').replace(/\r\n/g, '\n').split('\n')
      const out = []
      let i = 0
      let inUl = false
      let inOl = false
      const closeList = () => { if (inUl) { out.push('</ul>'); inUl = false } if (inOl) { out.push('</ol>'); inOl = false } }
      while (i < lines.length) {
        const line = lines[i]
        // 代码块 ```
        if (/^```/.test(line)) {
          closeList()
          const buf = []
          i++
          while (i < lines.length && !/^```/.test(lines[i])) { buf.push(lines[i]); i++ }
          i++ // 跳过结束 ```
          out.push(`<pre class="rdw-md-pre"><code>${esc(buf.join('\n'))}</code></pre>`)
          continue
        }
        // 表格：当前行含 | 且下一行是分隔行 |---|---|
        if (/\|/.test(line) && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1]) && /-/.test(lines[i + 1])) {
          closeList()
          const parseRow = (row) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim())
          const header = parseRow(line)
          i += 2
          const rows = []
          while (i < lines.length && /\|/.test(lines[i]) && lines[i].trim()) { rows.push(parseRow(lines[i])); i++ }
          out.push('<table class="rdw-md-table"><thead><tr>' + header.map((c) => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>' +
            rows.map((r) => '<tr>' + r.map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>').join('') + '</tbody></table>')
          continue
        }
        // 标题
        const h = line.match(/^(#{1,6})\s+(.*)$/)
        if (h) { closeList(); const lv = h[1].length; out.push(`<h${lv} class="rdw-md-h">${inline(h[2])}</h${lv}>`); i++; continue }
        // 分隔线
        if (/^\s*([-*_])\1{2,}\s*$/.test(line)) { closeList(); out.push('<hr class="rdw-md-hr"/>'); i++; continue }
        // 引用
        if (/^\s*>\s?/.test(line)) { closeList(); out.push(`<blockquote class="rdw-md-quote">${inline(line.replace(/^\s*>\s?/, ''))}</blockquote>`); i++; continue }
        // 无序列表
        const ul = line.match(/^\s*[-*+]\s+(.*)$/)
        if (ul) { if (!inUl) { closeList(); out.push('<ul class="rdw-md-ul">'); inUl = true } out.push(`<li>${inline(ul[1])}</li>`); i++; continue }
        // 有序列表
        const ol = line.match(/^\s*\d+\.\s+(.*)$/)
        if (ol) { if (!inOl) { closeList(); out.push('<ol class="rdw-md-ol">'); inOl = true } out.push(`<li>${inline(ol[1])}</li>`); i++; continue }
        // 空行
        if (!line.trim()) { closeList(); i++; continue }
        // 普通段落
        closeList(); out.push(`<p class="rdw-md-p">${inline(line)}</p>`); i++
      }
      closeList()
      return out.join('\n')
    }

    function formatTime(value) {
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return String(value ?? '')
      const pad = (number) => String(number).padStart(2, '0')
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
    }

    /**
     * 单元格/详情统一的时间展示：飞书日期字段原样回的是 ISO 串
     * （2026-10-10T00:00:00.000+08:00），直接显示又长又难扫，这里统一成
     * yyyy-MM-dd HH:mm:ss。只认带日期+时间的串，普通文本原样返回，
     * 避免把「需求编号」这类数字/短横线误当时间。
     */
    /** 飞书内部主键这类字段，不给人看。 */
    /**
     * 专家在界面上统一显示成「别名 · 职务」。
     * 别名和职务都是使用者自己填的自定义文本，可能只填一个、也可能都不填：
     *  - 两个都有 → 别名 · 职务
     *  - 只有一个 → 显示那一个
     *  - 都没有   → 退回专家标识，不显示空白
     */
    function expertLabel(expert) {
      const alias = String(expert?.displayName ?? '').trim()
      const role = String(expert?.profession ?? '').trim()
      if (alias && role) return alias + ' · ' + role
      if (alias) return alias
      if (role) return role
      return String(expert?.agentId ?? expert?.id ?? expert?.name ?? '专家')
    }

    function isInternalKey(key) {
      return /^(record_id|recordId|recordIDs|_id)$/i.test(String(key ?? '').trim())
    }
    function formatCellValue(value) {
      const raw = String(value ?? '').trim()
      if (!raw) return ''
      const iso = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$/.exec(raw)
      if (!iso) return raw
      const pad = (number) => String(number).padStart(2, '0')
      const date = new Date(raw)
      if (Number.isNaN(date.getTime())) return `${iso[1]} ${iso[2]}:${iso[3]}:${iso[4] ?? '00'}`
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    }

    /**
     * 交付指令。第四段专家信息来自「专家与专家团」模块：选中的专家/专家团会变成
     * 指令开头的角色设定，AI 一读到就知道该以谁的身份做需求理解与实现。
     */
    function expertInstructionLines(pick) {
      if (!pick) return []
      if (pick.kind === 'team') {
        const lines = [`请你按「${pick.name}」这个专家团的分工来完成下面这条开发需求。`]
        if (pick.profession) lines.push(`专家团定位：${pick.profession}`)
        if (pick.description) lines.push(`说明：${pick.description}`)
        const members = pick.memberDetails ?? []
        const leadId = pick.lead
        if (members.length) {
          lines.push('成员与角色：')
          for (const member of members) {
            const memberId = member.agentId ?? member.id ?? ''
            lines.push(`- ${member.displayName || member.name} · ${member.profession || member.name}${memberId && memberId === leadId ? '（团长）' : ''}：${member.description || ''}`)
            if (member.path) lines.push(`  角色定义文件：${member.path}`)
          }
        } else if ((pick.members ?? []).length) {
          lines.push(`成员（专家标识）：${(pick.members ?? []).join('、')}`)
        }
        if ((pick.flow ?? []).length) {
          lines.push('协作流程：')
          for (const [index, step] of pick.flow.entries()) lines.push(`${index + 1}. ${step}`)
        }
        lines.push('每个人只做自己角色范围内的事；团长负责汇总与最终验收。')
        return lines
      }
      const lines = [`请你以「${pick.displayName || pick.name} · ${pick.profession || pick.name}」这个专家的身份来完成下面这条开发需求。`]
      if (pick.path) lines.push(`角色定义文件：${pick.path}（先读它，按里面的能力范围、工作流程与输出规范执行）`)
      if (pick.description) lines.push(`这个专家擅长：${pick.description}`)
      return lines
    }

    /** 把选中的专家（settings.expert）配上已加载的专家数据，得到可渲染的角色信息。 */
    function resolveExpertPick(settings, expertData) {
      const selected = String(settings?.expert ?? '')
      if (!selected) return null
      const [kind, id] = selected.split(':')
      if (kind === 'team') {
        const team = (expertData?.teams ?? []).find((entry) => entry.id === id)
        if (!team) return null
        const memberDetails = team.members.map((member) => (expertData?.experts ?? []).find((expert) => expert.agentId === member)).filter(Boolean)
        return { ...team, kind: 'team', memberDetails }
      }
      const expert = (expertData?.experts ?? []).find((entry) => entry.agentId === id)
      return expert ? { ...expert, kind: 'expert' } : null
    }

    /**
     * 「交给 AI 完善并创建」用的专业养成指令：用户只写一段描述，剩下的由 agent 按
     * 固定流程补齐并**直接落盘**。
     *
     * 这里刻意写成一份可执行的作业单：目标文件绝对路径、精确的文件格式、内部 6 步流程、
     * 自检项，以及最重要的一条 —— 不要反问用户、不许要求确认（信息不足按专业判断补齐，
     * 把假设写在文件末尾）。这份指令既可以直接发进对话（agent 模式），也可以复制/插入输入框。
     */
    function expertEnrichmentPrompt(options) {
      const isTeam = options?.mode === 'team'
      const description = String(options?.description ?? '').trim()
      const dir = String(options?.dir ?? '').trim()
      const teamFile = String(options?.teamFile ?? '').trim()
      const id = String(options?.id ?? '').trim()
      const displayName = String(options?.displayName ?? '').trim()
      const known = (options?.existingExperts ?? []).map((entry) => entry.agentId).filter(Boolean)
      const head = isTeam
        ? [
            '你是 DeepSeek Harness 的「专家团架构师」。请把下面这段粗略描述，完善成一个能立刻开工的专家团（团长 + 成员分工），并**直接落盘**。',
          ]
        : ['你是 DeepSeek Harness 的「专家架构师」。请把下面这段粗略描述，完善成一位能立刻上岗的专家角色定义，并**直接落盘**。']
      const lines = [...head, '', '## 用户的原话（唯一输入）', '"""', description || '（用户只写了这些，剩下的你按专业判断补齐）', '"""', '']
      if (isTeam) {
        lines.push(
          '## 你要产出的东西',
          `1. **专家团条目**：追加进 \`${teamFile || '<专家团清单文件>'}\` 的 \`teams\` 数组，字段：\`{ id, name, profession, description, lead, members, flow, createdAt }\``,
          `   - \`members\` 是成员专家的标识数组（kebab-case 英文）；\`lead\` 取最该拍板的那位；\`flow\` 是协作步骤（3-6 条）。`,
          `2. **缺的成员专家**：每位补一份角色定义文件 \`${dir || '<专家目录>'}\\<成员标识>.md\`（格式见下），团队里没有的成员才需要补。`,
          known.length ? `   - 项目里已有的专家：${known.join('、')}（能复用就复用，不要重复造）` : '',
          '',
          '## 单个专家文件的格式（Claude / Codex / DSH 都能读）',
        )
      } else {
        lines.push(
          '## 你要产出的东西',
          `1. **一个文件**：\`${dir || '<专家目录>'}\\${id ? `${id}.md` : '<标识>.md'}\`${id ? '（标识你已指定，直接用它）' : '（标识用 kebab-case 小写英文，自己按描述取一个，例如 payment-reconcile-expert）'}。`,
          '2. 内容格式（标准 agents 角色定义）：',
        )
      }
      lines.push(
        '```',
        '---',
        `name: ${id || '<标识>'}`,
        'description: <一句话：他负责什么，什么时候该请他>',
        `displayName: ${displayName || '<中文短名，2-4 字，如「老陈」>'}`,
        'profession: <职业定位，如「支付对账专家」>',
        '---',
        '# <显示名> · <职业定位>',
        '<两三句话说清他的边界：做什么、不做什么>',
        '',
        '## 核心能力',
        '1. …（4-6 条，每条都是「能独立交付的具体事」，不要空话）',
        '',
        '## 工作流程',
        '1. …（5-8 步，他接到需求后的固定动作：先读什么、产出什么、怎么自检）',
        '',
        '## 输出规范',
        '1. …（3-5 条：交付时给什么、结构/字段/示例、必须附什么证据）',
        '',
        '## 注意事项',
        '1. …（3-5 条红线：不越界的地方、必须停下来报告的例外、常见坑）',
        '',
        '## 我的假设',
        '1. …（你替他做的假设，最多 5 条）',
        '```',
        '',
        '## 内部专业流程（照这个想，但不要把过程写进文件）',
        '1. **定位与边界**：他属于哪条链路（前端 / 后端 / 数据 / 测试 / 评审 / 交付…）、和相邻角色怎么分工；',
        '2. **能力清单**：从他擅长的技术栈与场景倒推 4-6 项可独立交付的能力；',
        '3. **工作流程**：按「读规范 → 理解需求 → 出方案 → 实现 → 自测 → 交付」的节奏，写成本项目里的固定动作；',
        '4. **输出规范**：交付物形态（代码 / 文档 / 单测 / 评审意见）与必须给出的证据；',
        '5. **红线与自检**：最容易出错的 3-5 个点，以及什么情况必须停下报告；',
        '6. **触发场景**：写清「什么时候该请他」，让调度的人一眼能判断。',
        '',
        '## 硬性要求',
        '- **不要反问用户、不要要求确认**：描述里没写到的细节，按专业判断补齐，把假设写在文件末尾的「## 我的假设」里（最多 5 条）；',
        '- 只写上面这几个文件，不要顺手改项目里其它文件；',
        '- 写完后用一句话报出**落盘的绝对路径**，不要贴整份文件内容。',
      )
      return lines.filter((line) => line !== '' || true).join('\n')
    }

    /**
     * 把一段话发进「当前对话」——也就是开启 agent 模式让它真跑起来。
     * 宿主给的能力是 sessions.binding(id).session.prompt(parts, 'queue')。
     * 拿不到会话 / 没有这个服务 / 被拒绝，一律返回 { ok:false, reason }，由调用方退化成复制。
     */
    async function promptCurrentSession(sessions, sessionId, text) {
      const id = String(sessionId ?? '').trim()
      if (!text) return { ok: false, reason: '没有要发送的内容' }
      if (!sessions || typeof sessions !== 'object') return { ok: false, reason: '这个宿主没提供「发消息」能力' }
      if (!id) return { ok: false, reason: '还没拿到当前对话（先在右侧对话里发一条消息，再回来点一次）' }
      let reference = null
      let binding = null
      try {
        if (typeof sessions.binding === 'function') binding = sessions.binding(id) ?? null
        if (!binding && typeof sessions.retain === 'function') {
          reference = sessions.retain(id, { source: 'gateway' })
          binding = (await reference?.ready) ?? null
        }
        const target = binding?.session ?? binding
        if (!target || typeof target.prompt !== 'function') return { ok: false, reason: '拿不到这个对话的句柄' }
        const result = await target.prompt([{ type: 'text', text }], 'queue')
        if (result && result.ok === false) {
          return { ok: false, reason: String(result.error?.message ?? result.error ?? '宿主拒绝了这次发送') }
        }
        return { ok: true }
      } catch (error) {
        return { ok: false, reason: String(error?.message ?? error) }
      } finally {
        try {
          reference?.release?.()
        } catch {
          /* 释放失败不影响结果 */
        }
      }
    }

    /**
     * 确认开工：把一段开发指令**真正发出去**，让 AI 在目标工作区里跑起来。
     *
     * 三级降级（每一级失败都往下走，绝不把异常抛到用户面前）：
     *   ① 新建会话 + 发送：sessions.create({cwd|workspaceId}) → retain → session.prompt(parts,'queue')
     *   ② 发到当前对话：复用 promptCurrentSession（宿主只给了当前会话时走这条）
     *   ③ 剪贴板兜底：前两级都不行，至少把指令复制走，用户自己粘贴
     *
     * ⚠️ sessions.create 的**声明与实现不一致**（老周实读 asar 确认）：
     *    声明写 Promise<SessionId>（字符串），实现末尾 `return result` 返回整个 RemoteResult
     *    `{ ok, value:{ sessionId }, error }`。所以两种返回形态都必须吃。
     *    `ok === false` 视为失败 → 降级，不抛给用户。
     *
     * @returns {{ok:boolean, level:'new-session'|'current-session'|'clipboard'|'none', sessionId?:string, reason?:string}}
     */
    async function startTaskInWorkspace(service, text, projectDir, currentSessionId) {
      const { sessions, workspaces, uiWorkspace } = service ?? {}
      const dir = String(projectDir ?? '').trim()
      if (!text) return { ok: false, level: 'none', reason: '没有要发送的内容' }

      // ① 新建会话 + 发送
      if (dir && sessions && typeof sessions.create === 'function') {
        try {
          // workspaces 是可选依赖：拿不到就退回 { cwd } 直建，不要因为缺它而整条降级
          let workspaceId
          if (workspaces && typeof workspaces.create === 'function') {
            const ws = await workspaces.create({ path: dir }).catch(() => null)
            workspaceId = ws?.workspaceId
          }
          const created = await sessions.create(workspaceId ? { workspaceId } : { cwd: dir })
          const sessionId = typeof created === 'string'
            ? created
            : created?.ok === true
              ? created.value?.sessionId
              : created?.sessionId
          if (sessionId) {
            let ref = null
            try {
              if (typeof sessions.retain === 'function') ref = sessions.retain(sessionId, { source: 'gateway' })
              const binding = (await ref?.ready) ?? (typeof sessions.binding === 'function' ? sessions.binding(sessionId) : null)
              const target = binding?.session ?? binding
              if (target && typeof target.prompt === 'function') {
                const r = await target.prompt([{ type: 'text', text }], 'queue')
                if (!r || r.ok !== false) {
                  // 把新会话切到前台，用户能立刻看到它在跑
                  try {
                    uiWorkspace?.openSession?.(sessionId)
                  } catch {
                    /* 打不开前台不影响已经发出去这件事 */
                  }
                  return { ok: true, level: 'new-session', sessionId }
                }
              }
            } finally {
              try {
                ref?.release?.()
              } catch {
                /* 释放失败不影响结果 */
              }
            }
          }
        } catch {
          /* 建会话/发送失败 → 落到下一级 */
        }
      }

      // ② 发到当前对话
      const sent = await promptCurrentSession(sessions, currentSessionId, text)
      if (sent.ok) return { ok: true, level: 'current-session' }

      // ③ 剪贴板兜底
      try {
        await navigator.clipboard.writeText(text)
        return { ok: true, level: 'clipboard', reason: sent.reason }
      } catch {
        return { ok: false, level: 'none', reason: sent.reason }
      }
    }

    /**
     * 「确认，开始任务」的完整业务逻辑（纯函数，不碰 UI）。
     *
     * 抽出来的原因：弹窗交互逻辑要能被测试直接造反例，而不必依赖桩 React 的 setState/setToast。
     * 组件里的 confirmStartTask 只负责调它 + 把结果转成 toast。
     *
     * 关键分支（问题 B 的修法）：**旧宿主没有 sessions 时只复制，不写 runs、不回写飞书**。
     * 否则会出现「文案说复制、实际却把任务标成开工」的误导性副作用。
     *
     * @param {object} p
     * @param {object} p.service         宿主服务（sessions / workspaces / uiWorkspace）
     * @param {string} p.text            指令正文（用户在弹窗里编辑后的内容）
     * @param {string} p.dir             目标工作区目录
     * @param {string} [p.currentSessionId] 当前会话 id（二级降级用）
     * @param {Function} [p.onUpdateRun] (id, status, note) => Promise，写 /runs
     * @param {Function} [p.writeBack]   (field, value) => Promise，回写飞书
     * @param {object} [p.clipboard]     剪贴板对象（默认 navigator.clipboard，测试可注入）
     * @param {string} [p.itemId]        需求记录 id（写 runs 用）
     * @param {string} [p.title]         需求标题（仅用于返回/日志）
     * @returns {Promise<{ok:boolean, level:string, wroteRun:boolean, sessionId?:string, reason?:string}>}
     */
    async function runConfirmTask({
      service,
      text,
      dir,
      currentSessionId,
      onUpdateRun,
      writeBack,
      clipboard,
      itemId,
      title,
    } = {}) {
      const body = String(text ?? '').trim()
      if (!body) return { ok: false, level: 'none', wroteRun: false, reason: '指令是空的' }

      const hasSessions = Boolean(service && service.sessions)

      // 旧宿主（没有 sessions）：只复制，不建会话、不写 runs、不回写飞书。
      // 文案会显示「复制指令」，行为必须与之一致。
      if (!hasSessions) {
        const clip = clipboard ?? (typeof navigator !== 'undefined' ? navigator.clipboard : undefined)
        try {
          await clip.writeText(body)
          return { ok: true, level: 'clipboard', wroteRun: false, reason: '当前宿主不支持自动建会话，已复制指令' }
        } catch {
          return { ok: false, level: 'none', wroteRun: false, reason: '剪贴板不可用' }
        }
      }

      // 有 sessions：走三级降级
      const result = await startTaskInWorkspace(service, body, dir, currentSessionId)
      if (!result.ok) return { ok: false, level: result.level, wroteRun: false, reason: result.reason }

      // 发送成功才写 runs（in-progress + 已确认开工）并回写飞书状态
      let wroteRun = false
      try {
        if (typeof onUpdateRun === 'function' && itemId) {
          await onUpdateRun(itemId, 'in-progress', '已确认开工')
          wroteRun = true
        }
      } catch {
        /* 记录失败不影响已经发出去这件事 */
      }
      try {
        if (typeof writeBack === 'function') await writeBack('status', '开发中')
      } catch {
        /* 回写飞书失败也不阻断 */
      }
      return { ok: true, level: result.level, wroteRun, sessionId: result.sessionId }
    }

    /**
     * 开场白：以某个专家/专家团的身份开始这轮对话时要说的第一句。
     * 「复制开场白」和对话输入框的「＋ 专家」都走这里，保证两处措辞一致。
     */
    function expertOpenerText(pick) {
      if (!pick) return ''
      if (pick.kind === 'team') return `请「${pick.name}」这个专家团帮我做事：先读角色定义文件，再按分工接手我的需求。`
      const name = pick.displayName || pick.name || pick.agentId || pick.id || ''
      const profession = pick.profession || name
      return `请以「${name} · ${profession}」的身份帮我继续；角色定义：${pick.path ?? ''}`
    }

    /** 开发指令默认以 /agent-teams 开头：斜杠命令必须在整条消息的最前面才会被识别。 */
    const AGENT_TEAMS_COMMAND = '/agent-teams'

    function buildInstruction(item, settings, skills, pick) {
      const lines = [AGENT_TEAMS_COMMAND, '']
      const expertLines = expertInstructionLines(pick)
      if (expertLines.length) {
        lines.push(...expertLines)
        lines.push('')
      }
      lines.push(`请在本地项目「${settings.projectDir || '（还没选择项目目录）'}」里完成下面这条开发需求。`)
      lines.push('')

      // ## 需求信息：主字段 + 其它字段（期望完成时间/来源/流程类型/需求类型等）统一成列表
      lines.push('## 需求信息')
      const shown = new Set(['需求标题', '需求编号', '状态', '负责人', '优先级', '所属项目', '原始需求', '详细设计', '详细设计链接', '开发补充描述', '验收标准'])
      const info = []
      if (item.title) info.push(['需求标题', item.title])
      if (item.code) info.push(['需求编号', item.code])
      if (item.owner) info.push(['负责人', item.owner])
      if (item.priority) info.push(['优先级', item.priority])
      if (item.project) info.push(['所属项目', item.project])
      if (item.status) info.push(['当前状态', item.status])
      // record_id 是飞书内部主键，对看需求没用，详情与指令里都不展示
      const rest = Object.entries(item.fields ?? {}).filter(([key, value]) => value && !shown.has(key) && !isInternalKey(key))
      for (const [key, value] of rest) info.push([key, formatCellValue(value)])
      if (info.length) {
        for (const [key, value] of info) lines.push(`- ${key}：${value}`)
      } else {
        lines.push('- （需求信息为空）')
      }
      lines.push('')

      // ## 开工前强制门禁：通用表述，不硬编码具体项目路径；项目特定路径由项目档案给出
      lines.push('## 开工前强制门禁（按顺序，缺一不可）')
      lines.push('1. 先读项目根目录的 `AGENTS.md`，再读项目规范目录（如 `doc/standards/README.md`）与项目档案，确认角色必读映射。')
      lines.push('2. 按角色映射只读本角色必读的规范，不要全量读。')
      lines.push('3. 走项目既定的开发流程 skill（如 `feature-dev`）；复杂需求按其完整阶段推进，每个阶段完成后等确认再继续。')
      lines.push('4. **若上述文件读不到或缺失，立即停下向用户确认，禁止凭记忆或旧项目经验开工。**')
      lines.push('5. 开发任务需求以流程阶段产出为准（如 `openspec/changes/<change-name>/` 下的 proposal/design/spec/tasks）。')
      lines.push('')

      // ## 需求内容：正文块
      const blocks = [
        ['原始需求', item.rawRequirement],
        ['详细设计', item.design],
        ['详细设计链接', item.designLink],
        ['开发补充描述', item.devSupplement],
        ['验收标准', item.acceptance],
      ].filter((pair) => pair[1])
      if (blocks.length) {
        lines.push('## 需求内容')
        for (const [label, value] of blocks) {
          lines.push(`### ${label}`)
          lines.push(String(value))
          lines.push('')
        }
      }

      // ## 开发要求：流程/范围/验证降级/红线/敏感字段
      lines.push('## 开发要求')
      lines.push('1. 严格按本仓库既有规范与开发流程推进，每个阶段完成后等待确认再继续。')
      lines.push('2. 改动范围以项目实际为准；先确认本仓库是前端/后端/多模块哪一类，不要臆造不存在的工程（如本仓库无前端工程，就只改后端）。')
      lines.push('3. 验证：优先跑项目档案给出的编译/测试命令；若本地依赖拉不到导致无法编译，如实说明「本地依赖不可拉取，本轮不编译」，改用静态核对（括号配平、import 解析、`git diff --check`、变更边界核对），并列出**未覆盖项**。**不得把未编译写成通过。**')
      lines.push('4. 不要改动与本需求无关的文件；动手前先确认红线文件不在本次 diff 中。')
      lines.push('5. 敏感字段（证件号、手机号、银行卡号等）不得进入日志。')
      if (settings.projectDir) {
        lines.push(`6. 工作目录固定为：${settings.projectDir}`)
      }
      if (skills?.items?.length) {
        const names = skills.items.slice(0, 8).map((skill) => skill.name).join('、')
        lines.push('')
        lines.push(`可用 skill（节选）：${names}`)
      }
      return lines.join('\n')
    }

    /**
     * 模块级开发指令模板渲染（需求1）。
     *
     * 硬要求：**模板为空/缺省时，输出必须与 buildInstruction 逐字节一致**（T1-01）。
     * 所以这里先算 defaultFull，模板空就直接返回它，一个字不改。
     *
     * 渲染规则（老周定稿，写死不许猜）：
     *  - 前缀 `/agent-teams\n\n` 固定，不可删
     *  - 一次性替换（不用 while 循环，防递归）
     *  - {{defaultBody}} 是「已渲染成品」，里面若出现 {{...}} 字样不再二次替换
     *  - 未知占位符原样保留
     */
    /**
     * 剥掉开头的 `/agent-teams` 前缀（需求1 方案A）。
     *
     * 前缀是系统常量（AGENT_TEAMS_COMMAND），从来不是用户可配项。模板只放正文，前缀由系统统一加。
     * 三处共用这一个函数，避免三份正则漂移：
     *  1) insertDefaultBody：剥 buildInstruction 的固定前缀
     *  2) {{defaultBody}}：与 1) 同源
     *  3) 渲染器出口：剥用户模板渲染结果的前缀（手写前缀时去重）
     *
     * 只剥开头（^ 锚定），正文中间出现的 /agent-teams 不动（那是用户正文内容）。
     * 大小写不敏感，容忍 /Agent-Teams。只剥一次，不用循环。
     */
    function stripAgentTeamsPrefix(text) {
      return String(text ?? '').replace(/^\s*\/agent-teams\s*\n?/i, '')
    }

    /**
     * 「插入默认指令正文」按钮的核心逻辑（纯函数，可直测）：
     * 把 buildInstruction 当前输出**去掉前缀**作为模板草稿。模板只放正文，前缀由系统加（方案A）。
     * insertDefaultBody 只负责 setTplDraft(buildTemplateDraft(...))，逻辑在这里一份。
     */
    function buildTemplateDraft(item, settings, skills, pick) {
      return stripAgentTeamsPrefix(buildInstruction(item, settings, skills, pick))
    }

    /**
     * 「保存模板」的核心逻辑（纯函数，可直测，D-77）：
     * 给定当前全量 modules 数组 + 目标模块 key + 新模板，返回**新的全量 modules 数组**。
     * 空模板 → 删掉 instructionTemplate 字段（回到默认）；有值 → 写入（已由调用方截断到 8000）。
     *
     * 抽出来的原因：saveTemplate 原来直接读闭包里的 `view`，而 view 未定义 → ReferenceError 被 catch 吞掉，
     * 用户看到「保存失败」但 saveModules 从未被调（D-76）。纯函数收 currentModules 参数，从根上不会有「从哪拿 view」的问题。
     */
    function computeNextModules(currentModules, moduleKey, newTemplate) {
      const list = Array.isArray(currentModules) ? currentModules : []
      const value = String(newTemplate ?? '').trim()
      return list.map((mod) => {
        if (!mod || mod.key !== moduleKey) return mod
        const copy = { ...mod }
        if (value) copy.instructionTemplate = value
        else delete copy.instructionTemplate
        return copy
      })
    }

    /* ------------------------------------------------------- WeKnora 知识同步（前端纯函数 + 常量） */

    /**
     * 工作台内置默认的知识同步配置（与后端 DEFAULT_WENKORA_SYNC 完全一致）。
     * 模板 B（详细版）：Markdown，占位符用单花括号 {xxx}（与指令模板的 {{xxx}} 区分，避免两套渲染器互相误伤）。
     * 只在「模块级 / 全局都没配」时兜底；老 view.json 没有 weknoraSync 字段时全部走这里，零迁移。
     */
    const DEFAULT_WEKNORA_TEMPLATE = [
      '# 【开发沉淀】{需求标题}（{需求编号}）',
      '',
      '> 项目：{项目名} ｜ 模块：{模块名} ｜ 负责人：{负责人}',
      '> 需求类型：{需求类型} ｜ 优先级：{优先级} ｜ 流程类型：{流程类型}',
      '> 当前状态：{状态} ｜ 沉淀时间：{时间}',
      '',
      '## 一、需求概述',
      '',
      '### 背景与问题',
      '{原始需求}',
      '',
      '### 目标与验收标准',
      '- 目标：{目标}',
      '- 验收：{测试结论}',
      '',
      '### 非目标（本期不做）',
      '{非目标}',
      '',
      '## 二、技术实现',
      '',
      '### 方案与选型',
      '{详细设计}',
      '',
      '### 改动范围（接口 / 表 / 字段 / 文件）',
      '- 需求编号：{需求编号}',
      '- 设计文档：{设计文档}',
      '',
      '### 影响面与回滚',
      '{影响面}',
      '',
      '### 评审结论',
      '{评审结论}',
      '',
      '## 三、经验沉淀',
      '',
      '### 适用场景',
      '（什么类型的需求可以直接复用本条经验）',
      '',
      '### 可复用做法',
      '（2~5 条可迁移到其他需求的具体做法，写结论不写过程）',
      '',
      '### 踩坑与规避',
      '（遇到的问题 → 原因 → 解决方式）',
      '',
      '### 注意事项与边界',
      '（什么情况下不适用、有什么前置条件）',
      '',
      '### 检索关键词',
      '{项目名}、{需求类型}、{需求标题}',
    ].join('\n')

    /**
     * 工作台内置默认标签（已取消：同步文档不再带任何标签，保留空数组以兼容既有 resolve 结构）。
     */
    const DEFAULT_WEKNORA_TAGS = []

    /** 内置默认的完整 weknoraSync 配置对象（与后端 DEFAULT_WENKORA_SYNC 同形）。 */
    const DEFAULT_WEKNORA_SYNC = { enabled: false, template: DEFAULT_WEKNORA_TEMPLATE, tags: DEFAULT_WEKNORA_TAGS }

    /**
     * 沉淀标签的多选候选（按维度分组）。业务线固定单选，产品可多选，类型单选。
     * 用户可在弹窗里点选切换；自定义标签仍可在「其他标签」里补。
     */
    const WEKNORA_TAG_GROUPS = [
      { key: '业务线', label: '业务线', multi: false, options: ['盖雅'] },
      { key: '产品', label: '产品', multi: true, options: ['核心人事', '技能', '薪酬'] },
      { key: '类型', label: '类型', multi: false, options: ['开发', '方案'] },
    ]

    /** 知识沉淀模板可用占位符（单花括号），供 UI 速查与文档说明。 */
    const WEKNORA_PLACEHOLDERS = [
      '需求标题', '需求编号', '负责人', '原始需求', '详细设计', '评审结论',
      '测试结论', '影响面', '项目名', '时间', '状态', '模块名', '需求类型', '阶段',
      '流程类型', '优先级', '目标', '非目标', '设计文档',
    ]

    /**
     * 指令模板变量说明（{{xxx}} 双花括号）。每个变量带中文含义，供编辑器展示，
     * 解决「添加变量不知道含义」的问题。kind=standard 为内置标准变量；fields.* 为多维表格字段。
     */
    const INSTRUCTION_VARS = [
      { key: 'title', label: '需求标题', desc: '这条需求的标题' },
      { key: 'code', label: '需求编号', desc: '需求编号（如 PR-2026xxx）' },
      { key: 'status', label: '状态', desc: '需求当前状态' },
      { key: 'project', label: '所属项目', desc: '需求所属项目' },
      { key: 'owner', label: '负责人', desc: '需求负责人' },
      { key: 'priority', label: '优先级', desc: '需求优先级' },
      { key: 'rawRequirement', label: '原始需求', desc: '原始需求内容/描述' },
      { key: 'design', label: '详细设计', desc: '详细设计内容' },
      { key: 'designLink', label: '详细设计链接', desc: '设计文档链接' },
      { key: 'devSupplement', label: '开发补充描述', desc: '开发补充说明' },
      { key: 'acceptance', label: '验收标准', desc: '验收标准' },
      { key: 'fields', label: '其余字段列表', desc: '所有非标准字段拼成的列表（- 字段名：值）' },
      { key: 'projectDir', label: '项目目录', desc: '当前模块的工作目录' },
      { key: 'expert', label: '专家角色', desc: '所选专家的角色设定' },
      { key: 'skills', label: '技能清单', desc: '可用技能名列表' },
      { key: 'defaultBody', label: '默认指令正文', desc: '系统默认生成的完整指令正文（不含前缀）' },
    ]

    /**
     * 三层 resolve：模块级 > 全局 > 内置默认（逐字段 nullish 合并）。
     * 纯函数，可直测。moduleSync / globalSync 都是 { enabled, template, tags[] } 形状。
     * 空串/空数组视为「没配」，回退下一层（避免用户清空后模板变成空文档）。
     */
    function resolveWeknoraSync(moduleSync, globalSync, defaults) {
      const base = defaults ?? DEFAULT_WEKNORA_SYNC
      const pick = (key, fallback) => {
        const m = moduleSync && typeof moduleSync === 'object' ? moduleSync[key] : undefined
        if (m !== undefined && m !== null && !(typeof m === 'string' && !m.trim()) && !(Array.isArray(m) && !m.length)) return m
        const g = globalSync && typeof globalSync === 'object' ? globalSync[key] : undefined
        if (g !== undefined && g !== null && !(typeof g === 'string' && !g.trim()) && !(Array.isArray(g) && !g.length)) return g
        return fallback
      }
      return {
        enabled: Boolean(pick('enabled', base.enabled)),
        template: String(pick('template', base.template)),
        tags: (Array.isArray(pick('tags', base.tags)) ? pick('tags', base.tags) : base.tags).map(String),
      }
    }

    /** 模块级 > 全局 > 内置默认：只取模板串。 */
    function resolveWeknoraTemplate(moduleSync, globalSync) {
      return resolveWeknoraSync(moduleSync, globalSync, DEFAULT_WEKNORA_SYNC).template
    }

    /** 模块级 > 全局 > 内置默认：只取标签数组。 */
    function resolveWeknoraTags(moduleSync, globalSync) {
      return resolveWeknoraSync(moduleSync, globalSync, DEFAULT_WEKNORA_SYNC).tags
    }

    /**
     * 渲染知识沉淀模板：把单花括号占位符 {xxx} 替换成 ctx[xxx]。
     * 缺值渲染成空串（不报错、不出现 "undefined"）；未知占位符原样保留（便于排查拼写）。
     * 纯函数，可直测。
     */
    function renderSyncTemplate(tpl, ctx) {
      const template = typeof tpl === 'string' ? tpl : ''
      const context = ctx && typeof ctx === 'object' ? ctx : {}
      // D-81：占位符正则与后端一致 [^{}\s]+（不含空白），避免前后端对「{a b}」判定不一致
      return template.replace(/\{([^{}\s]+)\}/g, (match, key) => {
        const name = String(key).trim()
        return Object.hasOwn(context, name) ? String(context[name] ?? '') : match
      })
    }

    /** 把标签数组（key:value 或纯值）渲染成最终字符串数组，占位符按 ctx 替换、去空、去重。 */
    function renderWeknoraTags(tags, ctx) {
      const list = Array.isArray(tags) ? tags : []
      const seen = new Set()
      const out = []
      for (const raw of list) {
        const text = renderSyncTemplate(String(raw ?? ''), ctx).trim()
        if (!text) continue
        if (seen.has(text)) continue
        seen.add(text)
        out.push(text)
      }
      return out
    }

    /** 从需求 item + 执行记录 run 组装渲染上下文（供模板与标签共用）。 */
    function buildWeknoraContext(item, run, module) {
      const fields = item?.fields ?? {}
      const pickField = (...names) => {
        for (const name of names) {
          const value = fields[name]
          if (value !== undefined && value !== null && String(value).trim()) return String(value)
        }
        return ''
      }
      const at = run?.at ? formatTime(run.at) : formatTime(new Date().toISOString())
      // 真实飞书表的字段名五花八门（二开内容/功能名称2/开发顾问…），标准化字段常为空。
      // 这里对关键占位符做「真实字段名兜底」，让沉淀文档能取到实际内容而不是空壳。
      const rawReq = String(item?.rawRequirement ?? '') || pickField('二开内容', '原始需求', '需求描述', '需求内容', '功能描述', '需求说明', '描述')
      const owner = String(item?.owner ?? '') || pickField('开发顾问', '负责人', '实施顾问', '指派', '处理人', '开发')
      const code = String(item?.code ?? '') || pickField('需求编号', '编号', '序号')
      const project = String(item?.project ?? '') || pickField('所属项目', '项目', '模块', '系统')
      return {
        需求标题: String(item?.title ?? ''),
        需求编号: code,
        负责人: owner,
        原始需求: rawReq,
        详细设计: String(item?.design ?? '') || pickField('详细设计', '设计', '技术方案', '开发方案'),
        评审结论: pickField('评审结论', '评审意见', '评审结果', '开发备注', 'skill处理备注'),
        测试结论: pickField('测试结论', '测试结果', '验收结论', '测试备注', '用户测试状态'),
        影响面: pickField('影响面', '影响范围', '影响', '合同范围'),
        项目名: project,
        时间: at,
        状态: String(item?.status ?? '') || pickField('状态', '开发|配置状态×', '开发修改状态'),
        模块名: String(module?.title ?? module?.key ?? ''),
        需求类型: pickField('需求类型', '类型', '需求|方案|问题') || String(item?.type ?? ''),
        阶段: String(run?.status ? (RUN_LABEL[run.status] ?? run.status) : (item?.status ?? '')),
        流程类型: pickField('流程类型', '流程') || '',
        优先级: String(item?.priority ?? '') || pickField('优先级'),
        目标: pickField('目标', '需求目标'),
        非目标: pickField('非目标', '不做的事'),
        设计文档: String(item?.designLink ?? '') || pickField('设计文档', '详细设计链接'),
      }
    }

    /**
     * 把 WeKnora knowledge-search 命中整理成「参考知识」列表行（纯函数，可直测）。
     * 真实命中字段是 knowledge_title / knowledge_description / matched_content / score，
     * 不是 title/snippet；同一篇文档会返回多个 chunk，这里按文档标题去重、每篇取首条（通常最高分），
     * 最多 5 条。返回字符串数组，形如 "- 标题（相关度 0.98）：摘要…"。
     */
    function buildKnowledgeSearchLines(hits, limit = 5) {
      const list = Array.isArray(hits) ? hits : []
      const pickText = (hit, keys) => {
        for (const key of keys) {
          const value = hit?.[key]
          if (value !== undefined && value !== null && String(value).trim()) return String(value).trim()
        }
        return ''
      }
      const seen = new Set()
      const lines = []
      for (const hit of list) {
        if (lines.length >= limit) break
        const title = pickText(hit, ['knowledge_title', 'title', 'name', 'knowledge_filename']) || `知识 ${lines.length + 1}`
        if (seen.has(title)) continue
        seen.add(title)
        const desc = pickText(hit, ['knowledge_description', 'snippet', 'matched_content', 'content'])
        const snippet = desc.replace(/\s+/g, ' ').slice(0, 200)
        const score = typeof hit?.score === 'number' && Number.isFinite(hit.score) ? `（相关度 ${hit.score.toFixed(2)}）` : ''
        lines.push(`- ${title}${score}${snippet ? `：${snippet}` : ''}`)
      }
      return lines
    }

    /**
     * 生成 WeKnora 文档 title：把标签渲染后拼成前缀，再接需求标题。
     * 例：tags=['项目:demo','类型:开发'] item.title='登录' → '项目:demo 类型:开发 登录'
     * 纯函数，可直测（P0「标签拼接」）。
     */
    function buildSyncTitle(tags, item, ctx) {
      const context = ctx ?? buildWeknoraContext(item, null, null)
      const renderedTags = renderWeknoraTags(tags, context)
      const title = String(item?.title ?? '知识沉淀')
      return renderedTags.length ? `${renderedTags.join(' ')} ${title}` : title
    }

    /**
     * 生成要写回 WeKnora 的 Markdown 文档（纯函数，可直测）。
     * 返回 { title, content, tags }：
     *  - title：标签前缀 + 需求标题（buildSyncTitle）
     *  - content：渲染后的模板正文 + 末尾 front-matter 风格的 tags 行
     *  - tags：渲染后的标签数组
     */
    function buildKnowledgeDoc(item, run, template, tags, module) {
      const ctx = buildWeknoraContext(item, run, module)
      const body = renderSyncTemplate(template, ctx).trim()
      const renderedTags = renderWeknoraTags(tags, ctx)
      const tagsLine = renderedTags.length ? `\n\n---\ntags: ${renderedTags.join(', ')}\n` : ''
      return {
        title: buildSyncTitle(tags, item, ctx),
        content: `${body}${tagsLine}`,
        tags: renderedTags,
      }
    }

    function renderInstructionTemplate(item, settings, skills, pick, tpl) {
      const defaultFull = buildInstruction(item, settings, skills, pick)
      const template = typeof tpl === 'string' ? tpl : ''
      // 模板空/全空白 → 原样返回默认指令（逐字节一致，T1-01/T1-06）
      if (!template.trim()) return defaultFull

      const defaultBody = stripAgentTeamsPrefix(defaultFull)
      // 占位符取值表。字段缺失给空串（不是 undefined，避免渲染出 "undefined"）。
      const shown = new Set(['需求标题', '需求编号', '状态', '负责人', '优先级', '所属项目', '原始需求', '详细设计', '详细设计链接', '开发补充描述', '验收标准'])
      const restFields = Object.entries(item.fields ?? {})
        .filter(([key, value]) => value && !shown.has(key) && !isInternalKey(key))
        .map(([key, value]) => `- ${key}：${formatCellValue(value)}`)
        .join('\n')
      const expertText = expertInstructionLines(pick).join('\n')
      const skillsText = skills?.items?.length ? skills.items.slice(0, 8).map((skill) => skill.name).join('、') : ''
      const ctx = {
        title: String(item.title ?? ''),
        code: String(item.code ?? ''),
        status: String(item.status ?? ''),
        project: String(item.project ?? ''),
        owner: String(item.owner ?? ''),
        priority: String(item.priority ?? ''),
        rawRequirement: String(item.rawRequirement ?? ''),
        design: String(item.design ?? ''),
        designLink: String(item.designLink ?? ''),
        devSupplement: String(item.devSupplement ?? ''),
        acceptance: String(item.acceptance ?? ''),
        fields: restFields,
        projectDir: String(settings?.projectDir ?? ''),
        expert: expertText,
        skills: skillsText,
      }
      // 一次性替换：defaultBody 用成品，其它查 ctx，未知原样保留。
      // 额外支持 {{fields.字段名}}：直接取 item.fields 里某个多维表格字段的值（供「勾选字段插入」用）。
      // 注意：字段名可能是中文，\w 不匹配中文，所以用 [^{}]+ 匹配任意非花括号字符。
      const rendered = template.replace(/\{\{([^{}]+)\}\}/g, (match, rawKey) => {
        const key = String(rawKey).trim()
        if (key === 'defaultBody') return defaultBody
        if (key.startsWith('fields.')) {
          const fieldName = key.slice('fields.'.length).trim()
          return formatCellValue(item.fields?.[fieldName] ?? '')
        }
        return Object.hasOwn(ctx, key) ? ctx[key] : match
      })
      // 前缀统一由系统加：剥掉用户模板渲染结果开头可能手写的 /agent-teams（去重），正文中间的保留
      return `${AGENT_TEAMS_COMMAND}\n\n${stripAgentTeamsPrefix(rendered)}`
    }

    /* ------------------------------------------------------- 开发需求模块 */

    const SEARCH_KEYS = ['title', 'status', 'project', 'owner', 'code', 'rawRequirement']

    /** 取某条需求在某个飞书字段上的值（标题走归一化后的 title）。 */
    function recordValue(item, field) {
      if (!field) return ''
      if (field === '需求标题') return String(item.title ?? '')
      return String(item.fields?.[field] ?? '')
    }

    function applyOverrides(items, overrides) {
      const keys = Object.keys(overrides ?? {})
      if (!keys.length) return items
      return items.map((item) => {
        const patch = overrides[item.id]
        if (!patch) return item
        return { ...item, fields: { ...item.fields, ...patch } }
      })
    }

    function matchesFilters(item, filters) {
      for (const filter of filters ?? []) {
        const raw = recordValue(item, filter.field)
        if (filter.values?.length && !filter.values.includes(raw)) return false
        if (filter.text && !raw.toLowerCase().includes(String(filter.text).toLowerCase())) return false
      }
      return true
    }

    const DEFAULT_LIST_FIELDS = ['需求编号', '需求标题', '状态', '需求类型', '优先级', '所属项目', '负责人', '期望完成时间']

    /** 侧边栏宽度：默认 168，可拖到 120~380 之间。 */
    const RAIL_MIN = 120
    const RAIL_MAX = 380
    const RAIL_DEFAULT = 168
    function clampRailWidth(value) {
      const number = Number(value)
      if (!Number.isFinite(number) || number <= 0) return RAIL_DEFAULT
      return Math.min(RAIL_MAX, Math.max(RAIL_MIN, Math.round(number)))
    }

    /** 记录详情栏宽度：默认 420，可拖到 300~760 之间。 */
    const DETAIL_MIN = 300
    const DETAIL_MAX = 760
    const DETAIL_DEFAULT = 420
    /** 内容区够宽时给列表留的宽度；再窄也至少给它 LIST_MIN_FLOOR。 */
    const LIST_MIN = 220
    const LIST_MIN_FLOOR = 120
    const DETAIL_HEIGHT_MIN = 140
    const DETAIL_HEIGHT_MAX = 720
    const DETAIL_HEIGHT_DEFAULT = 280
    /**
     * 详情栏宽度：**随内容区自适应，永远留出拖得动的余量**。
     * 列表最少留 120~220px，详情最少给到内容的 45% —— 以前列表固定留 220、
     * 详情固定最小 300，内容区一旦只有 520~560，两条边界就把宽度钉死了（拖了没反应）。
     */
    function clampDetailWidth(value, splitWidth) {
      // 实测宽度常带小数（399.985…），先取整，免得算出 279.985px 这种宽度
      const area = Number(splitWidth) > 0 ? Math.round(Number(splitWidth)) : DETAIL_MAX + LIST_MIN
      const asked = Number(value)
      // 「没配过」才用默认值；负数说明拖动时拖过头了，按最小宽度算（以前会被当成没配过 → 一下跳到最大，看着就是「乱跳/拖不动」）
      const absent = value === null || value === undefined || value === '' || !Number.isFinite(asked) || asked === 0
      const wanted = absent ? DETAIL_DEFAULT : Math.max(1, asked)
      const listMin = Math.min(LIST_MIN, Math.max(LIST_MIN_FLOOR, Math.round(area * 0.3)))
      const max = Math.max(LIST_MIN_FLOOR, Math.min(DETAIL_MAX, area - listMin))
      const min = Math.min(DETAIL_MIN, Math.round(max * 0.45))
      return Math.min(max, Math.max(min, Math.round(wanted)))
    }

    /** 上下堆叠（窄窗口）时详情的高度：同样保证列表还剩得下。 */
    function clampDetailHeight(value, splitHeight) {
      const area = Number(splitHeight) > 0 ? Math.round(Number(splitHeight)) : DETAIL_HEIGHT_MAX + 200
      const asked = Number(value)
      const absent = value === null || value === undefined || value === '' || !Number.isFinite(asked) || asked === 0
      const wanted = absent ? DETAIL_HEIGHT_DEFAULT : Math.max(1, asked)
      // 和宽度同一套思路：列表最少留 100~200px、详情最少占 45%，别把范围钉死
      const listMin = Math.min(200, Math.max(100, Math.round(area * 0.4)))
      const max = Math.max(100, Math.min(DETAIL_HEIGHT_MAX, area - listMin))
      const min = Math.min(DETAIL_HEIGHT_MIN, Math.round(max * 0.45))
      return Math.min(max, Math.max(min, Math.round(wanted)))
    }

    function defaultListFields(schemaFields, items) {
      const available = new Set(schemaFields.length ? schemaFields.map((field) => field.name) : Object.keys(items[0]?.fields ?? {}))
      const picked = DEFAULT_LIST_FIELDS.filter((name) => available.has(name))
      if (picked.length) return picked
      return [...available].slice(0, 6)
    }

    /** 按分组字段把需求切成若干模块，顺序遵循：手工排序 -> 字段选项顺序 -> 名称。 */
    function buildModules(items, groupField, schemaFields, view) {
      const buckets = new Map()
      for (const item of items) {
        const key = recordValue(item, groupField) || '（未填写）'
        if (!buckets.has(key)) buckets.set(key, [])
        buckets.get(key).push(item)
      }
      const manual = view?.moduleOrder ?? []
      const options = schemaFields.find((field) => field.name === groupField)?.options ?? []
      const rank = (key, list) => {
        const index = list.indexOf(key)
        return index === -1 ? 999 : index
      }
      return [...buckets.keys()]
        .sort((a, b) => {
          const byManual = rank(a, manual) - rank(b, manual)
          if (byManual) return byManual
          const byOption = rank(a, options) - rank(b, options)
          if (byOption) return byOption
          return String(a).localeCompare(String(b), 'zh')
        })
        .map((key) => ({ key, items: buckets.get(key) }))
    }

    /** 一张飞书表的模块：汇总清单 / 卡片看板 / 进度。表由外部传入，可多开。 */
    /**
     * 目录选择器（兜底）：官方 DeepSeek Harness 没有 uiWorkspace.pickDirectory()。
     *
     * 社区版 DSH Desktop 有那个服务，就继续用系统对话框；没有的时候改弹这个 ——
     * 数据来自插件自己的只读接口 /fs/list（只回目录），所以在任何宿主上都能挑项目目录。
     */
    function DirectoryPickerDialog({ initialPath, onPick, onClose }) {
      const [data, setData] = useState(null)
      const [input, setInput] = useState(String(initialPath ?? ''))
      const [loading, setLoading] = useState(false)
      const [error, setError] = useState('')

      const load = useCallback(async (next) => {
        setLoading(true)
        setError('')
        try {
          const query = next ? `?path=${encodeURIComponent(next)}` : ''
          const result = await api(`/fs/list${query}`)
          if (result?.ok === false) {
            setError(result.error || '打不开这个目录')
            return
          }
          setData(result)
          setInput(result.path || '')
        } catch (failure) {
          setError(failure.message || '读不到目录列表')
        } finally {
          setLoading(false)
        }
      }, [])

      useEffect(() => {
        load(String(initialPath ?? ''))
      }, [initialPath, load])

      const current = data?.path || ''
      const parent = data?.parent || ''
      const rowStyle = { padding: '4px 8px', minHeight: 28, borderRadius: 6 }
      const rows = current
        ? (data?.entries ?? []).map((entry) =>
            h(
              'button',
              {
                key: entry.path,
                type: 'button',
                className: 'rdw-mod',
                style: rowStyle,
                title: entry.path,
                onClick: () => load(entry.path),
                onDoubleClick: () => onPick?.(entry.path),
              },
              h('span', { className: 'rdw-mod-glyph' }, '📁'),
              h('span', { className: 'rdw-mod-label' }, entry.name),
            ),
          )
        : (data?.roots ?? []).map((root) =>
            h(
              'button',
              { key: root.path, type: 'button', className: 'rdw-mod', style: rowStyle, title: root.path, onClick: () => load(root.path) },
              h('span', { className: 'rdw-mod-glyph' }, '💽'),
              h('span', { className: 'rdw-mod-label' }, root.name),
            ),
          )

      return h(
        'div',
        { className: 'rdw-mask', role: 'presentation', onClick: onClose },
        h(
          'div',
          {
            className: 'rdw-modal',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': '选择项目目录',
            style: { width: 'min(920px,96vw)', height: 'min(86vh, 820px)', display: 'flex', flexDirection: 'column', overflow: 'hidden' },
            onClick: (event) => event.stopPropagation(),
          },
          h(
            'div',
            { className: 'rdw-modal-head' },
            h('strong', null, '选择项目目录'),
            h('span', { className: 'rdw-grow' }),
            h('button', { className: 'rdw-btn', type: 'button', onClick: onClose }, '取消'),
          ),
          h('div', { className: 'rdw-note', style: { marginBottom: 8 } }, '进目录点文件夹；选中目录后点「用这个目录」，会把绝对路径写进工作台设置。'),
          h(
            'div',
            { className: 'rdw-toolbar', style: { marginBottom: 8 } },
            h('input', {
              className: 'rdw-input',
              style: { flex: '1 1 240px', minWidth: 0 },
              value: input,
              placeholder: 'D:\\workspace\\your-project',
              'aria-label': '目录路径',
              onChange: (event) => setInput(event.target.value),
              onKeyDown: (event) => {
                if (event.key !== 'Enter') return
                event.preventDefault()
                if (input.trim()) load(input.trim())
              },
            }),
            h('button', { className: 'rdw-btn', type: 'button', onClick: () => input.trim() && load(input.trim()), disabled: loading || !input.trim() }, '前往'),
            data?.home ? h('button', { className: 'rdw-btn', type: 'button', onClick: () => load(data.home) }, '主目录') : null,
            parent ? h('button', { className: 'rdw-btn', type: 'button', onClick: () => load(parent) }, '上一级') : null,
          ),
          error ? h('div', { className: 'rdw-note', style: { color: 'var(--dsw-alias-label-danger,#ff6b6b)', marginBottom: 6 } }, error) : null,
          h(
            'div',
            {
              style: {
                flex: '1 1 auto',
                minHeight: 0,
                overflow: 'auto',
                border: '1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09))',
                borderRadius: 8,
                padding: 6,
              },
            },
            loading ? h('div', { className: 'rdw-empty' }, '读取中…') : null,
            !loading && !rows.length
              ? h('div', { className: 'rdw-empty' }, current ? '这个目录下没有子目录' : '选一个磁盘，或在上方输入路径后点「前往」')
              : null,
            ...rows,
          ),
          h(
            'div',
            { className: 'rdw-note', style: { marginTop: 8, overflowWrap: 'anywhere', display: 'flex', gap: 8 } },
            h('span', { style: { flex: '1 1 auto' } }, `当前目录：${current || '（未选择）'}`),
            h('span', null, current ? `${rows.length} 个子目录 · 双击文件夹可直接选中` : `${rows.length} 个磁盘`),
          ),
          h(
            'div',
            { className: 'rdw-toolbar', style: { marginTop: 10 } },
            h('button', { className: 'rdw-btn is-primary', type: 'button', disabled: !current, onClick: () => current && onPick?.(current) }, '用这个目录'),
            h('button', { className: 'rdw-btn', type: 'button', onClick: onClose }, '取消'),
          ),
        ),
      )
    }

    /**
     * 空态文案（v4.2）：以前读到 0 条也写「还没有读到」，看着像拉取失败。
     * 现在分清两件事 —— 「表本来就是空的」和「有数据但被筛选掉了」，并按 kind 说需求还是任务。
     */
    function emptyTableText(table, hasRecords, message = '') {
      if (message) return message
      const noun = table?.kind === 'task' ? '任务' : '需求'
      if (hasRecords) return `当前筛选下没有${noun}`
      return `这张表当前 0 条${noun}（已成功读取，表内暂无记录）`
    }

    function TableModule({ state, reloadState, uiWorkspace, table, view, saveView, runs, handOff, onUpdateRun, onOpenTable, onAddModule, expertData, reloadExperts, settingsOnly = false, onCloseSettings, onSavedSettings, service, module, saveModules, allModules, saveGlobalView, showDocsModule, globalWeknoraSync }) {
      const [rawData, setData] = useState({ configured: false, items: [] })
      const moduleOwned = Boolean(table?.own)
      const [schema, setSchema] = useState(null)
      const [loading, setLoading] = useState(false)
      const [failure, setFailure] = useState(null)
      const [query, setQuery] = useState('')
      const [selectedId, setSelectedId] = useState('')
      const [showSettings, setShowSettings] = useState(false)
      const [showConfig, setShowConfig] = useState(false)
      const [mode, setMode] = useState('list')
      const [toast, setToast] = useState('')
      const [instruction, setInstruction] = useState('')
      const [skills, setSkills] = useState(null)
      const [sources, setSources] = useState(null)
      const [overrides, setOverrides] = useState({})
      const [drag, setDrag] = useState(null)
      const [dropTarget, setDropTarget] = useState('')
      const [progressField, setProgressField] = useState('')
      const [pendingWrite, setPendingWrite] = useState(null)
      // 每个模块自己的「工作区」状态：目录、有没有配源、能不能读表。
      // 以前这里直接吃全局 settings.projectDir，所以改一个模块的目录，所有模块一起变。
      const [wsInfo, setWsInfo] = useState(null)
      const [walletOpen, setWalletOpen] = useState(false)
      const moduleKey = String(table?.moduleKey ?? '')
      // 详情分栏：宽度可拖、可单独收起（收起后列表恢复整宽，选中的记录不丢）
      const [detailWidth, setDetailWidth] = useState(() => clampDetailWidth(view?.detailWidth))
      const [detailCollapsed, setDetailCollapsed] = useState(() => Boolean(view?.detailCollapsed))
      const [detailDragging, setDetailDragging] = useState(false)
      // 窄窗口是上下堆叠，这时拖的是「详情高度」，所以另有一条横杠
      const [detailHeight, setDetailHeight] = useState(() => clampDetailHeight(view?.detailHeight))
      const [detailHeightDragging, setDetailHeightDragging] = useState(false)
      // 「详情占满」改成用户自己点，不再按宽度自动占满（自动占满会把拖拽条一起藏掉）
      const [detailFull, setDetailFull] = useState(() => Boolean(view?.detailFull))
      // 「上下排」也是显式选择：默认永远左右并排，这样任何宽度都能拖宽度（窄窗口自动上下排会让宽度不可调）
      const [detailStacked, setDetailStacked] = useState(() => Boolean(view?.detailStacked))
      // 拖拽次数：排障时能一眼看出「按了没反应」到底是没收到事件，还是收到但没生效
      const [dragCounts, setDragCounts] = useState({ starts: 0, moves: 0 })
      const dragSessionRef = useRef(null)
      const [splitRef, splitNodeRef, splitWidth, splitHeight] = useContainerSize()
      // v4.5.12 白屏复盘：这里曾经放过一个「保留旧数据」的 ref，但被另一处（目录选择弹窗）
      // 提前引用到，运行时抛 ReferenceError，整个工作台就白屏了。切换的顺滑改由服务端缓存保证。
      const [staleTick, setStaleTick] = useState(0)
      const showStale = useMemo(() => staleTick >= 0, [staleTick])

      const settings = state?.settings ?? {}
      const tableKey = table?.key ?? ''
      // 这个模块真正生效的工作目录：自己的目录优先，没填才跟随当前项目。
      const moduleDirNow = String(wsInfo?.projectDir || (moduleOwned ? '' : settings.projectDir) || '')
      const tableQuery = tableKey ? `?table=${encodeURIComponent(tableKey)}` : ''

      const loadSources = useCallback(async () => {
        try {
          setSources(await api('/sources'))
        } catch {
          setSources(null)
        }
      }, [])

      const loadFields = useCallback(async () => {
        if (!tableKey) {
          setSchema(null)
          return
        }
        try {
          setSchema(await api(`/fields${tableQuery}`))
        } catch {
          setSchema(null)
        }
      }, [tableKey, tableQuery])

      useEffect(() => {
        loadSources()
      }, [loadSources, settings.projectDir])

      // 模块的工作区：每次都向服务端要「这个模块自己的目录/源」，不拿全局设置顶替。
      const loadWorkspace = useCallback(async () => {
        if (!moduleKey) {
          setWsInfo(null)
          return
        }
        try {
          // /workspace 返回的是扁平结构：projectDir / ownProjectDir / inherited 都在顶层。
          // 以前保存后按 { workspace: {...} } 取，取到 null，界面就退回全局设置，
          // 表现成「改了一个模块的目录，看别的模块也变了」。
          setWsInfo(await api(`/workspace?module=${encodeURIComponent(moduleKey)}`))
        } catch {
          setWsInfo(null)
        }
      }, [moduleKey])

      useEffect(() => {
        void loadWorkspace()
      }, [loadWorkspace])

      const saveWorkspace = useCallback(async (projectDir) => {
        if (!moduleKey) throw new Error('这个模块还没有自己的数据来源，先点 🔗 配一张表')
        const result = await api('/workspace', { method: 'POST', body: JSON.stringify({ moduleKey, projectDir }) })
        setWsInfo(result ?? null)
        // 目录变了：重新读一次「这个模块」的目录与表，别让页面停在改之前的状态
        void loadWorkspace()
        void loadFields()
        return result
      }, [moduleKey, loadWorkspace, loadFields])

      useEffect(() => {
        if (state?.configured) loadFields()
      }, [state?.configured, loadFields])

      // 详情弹窗 / 回写确认框打开时按 Esc 关闭（先关最上层的确认框）
      useEffect(() => {
        if ((!selectedId && !pendingWrite) || typeof document === 'undefined') return undefined
        const onKey = (event) => {
          if (event.key !== 'Escape') return
          if (pendingWrite) setPendingWrite(null)
          else setSelectedId('')
        }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
      }, [selectedId, pendingWrite])

      useEffect(() => {
        if (typeof view?.detailWidth === 'number') setDetailWidth(clampDetailWidth(view.detailWidth))
      }, [view?.detailWidth])

      useEffect(() => {
        if (typeof view?.detailCollapsed === 'boolean') setDetailCollapsed(view.detailCollapsed)
      }, [view?.detailCollapsed])

      useEffect(() => {
        if (typeof view?.detailHeight === 'number') setDetailHeight(clampDetailHeight(view.detailHeight))
      }, [view?.detailHeight])

      useEffect(() => {
        if (typeof view?.detailFull === 'boolean') setDetailFull(view.detailFull)
      }, [view?.detailFull])

      useEffect(() => {
        if (typeof view?.detailStacked === 'boolean') setDetailStacked(view.detailStacked)
      }, [view?.detailStacked])

      /** 「上下排 / 并排」：显式切换，落到本表配置里。 */
      const setDetailStackedSaved = useCallback(
        (next) => {
          setDetailStacked(next)
          saveView({ detailStacked: next })
        },
        [saveView],
      )

      /** 「占满 / 并排」：占满是显式选择，不会再因为内容区窄就自动占满（那样会连拖拽条一起藏掉）。 */
      /** 详情栏尺寸的可调区间与当前值 —— 步进按钮到边界就禁用，避免「点了没反应」。 */
      const detailWidthNow = clampDetailWidth(detailWidth, splitWidth)
      const detailWidthMin = clampDetailWidth(1, splitWidth)
      const detailWidthMax = clampDetailWidth(99999, splitWidth)
      const detailHeightNow = clampDetailHeight(detailHeight, splitHeight)
      const detailHeightMin = clampDetailHeight(1, splitHeight)
      const detailHeightMax = clampDetailHeight(99999, splitHeight)

      const setDetailFullSaved = useCallback(
        (next) => {
          setDetailFull(next)
          saveView({ detailFull: next })
        },
        [saveView],
      )

      /** 界面自检上报（释障用）：把详情分栏的真实几何报给本机服务端。 */
      useEffect(() => {
        reportMetrics({
          module: 'table',
          tableKey,
          mode,
          selected: Boolean(selected),
          splitWidth: Math.round(splitWidth),
          splitHeight: Math.round(splitHeight),
          detailWidth: clampDetailWidth(detailWidth, splitWidth),
          detailHeight: clampDetailHeight(detailHeight, splitHeight),
          detailCollapsed,
          detailFull,
          detailStacked,
          widthRange: [clampDetailWidth(1, splitWidth), clampDetailWidth(99999, splitWidth)],
          barRendered: Boolean(selected) && !detailCollapsed && !detailFull && !detailStacked,
          dragStarts: dragCounts.starts,
          dragMoves: dragCounts.moves,
          bodyClass: typeof document === 'undefined' ? '' : String(document.body?.className ?? '').includes('rdw-pane-resizing') ? 'resizing' : 'idle',
        })
      }, [tableKey, mode, selectedId, splitWidth, splitHeight, detailWidth, detailHeight, detailCollapsed, detailFull, detailStacked, dragCounts.starts, dragCounts.moves])

      /** 收起 / 展开详情栏：只动这一栏，选中的记录留着，落到本表的配置里。 */
      const setDetailCollapsedSaved = useCallback(
        (next) => {
          setDetailCollapsed(next)
          saveView({ detailCollapsed: next })
        },
        [saveView],
      )

      /** 拖详情栏左边缘：向左拖变宽；松手才把宽度存回去。
       *  事件挂在 window 的捕获阶段 + 指针捕获，宿主就算把 mousemove 拦了也照样收得到。 */
      const beginDrag = useCallback((options) => {
        const active = dragSessionRef.current
        if (active && active.isActive()) return
        setDragCounts((prev) => ({ ...prev, starts: prev.starts + 1 }))
        const session = createDragSession({
          ...options,
          apply: (value) => {
            setDragCounts((prev) => ({ ...prev, moves: prev.moves + 1 }))
            options.apply(value)
          },
          source: typeof window === 'undefined' ? null : window,
          onEnd: () => {
            if (dragSessionRef.current === session) dragSessionRef.current = null
            setDetailDragging(false)
            setDetailHeightDragging(false)
            try {
              document.body.classList.remove('rdw-pane-resizing')
            } catch {
              /* 没有 document 就算了 */
            }
          },
        })
        dragSessionRef.current = session
      }, [])

      const startDetailDrag = useCallback(
        (event) => {
          if (typeof document === 'undefined') return
          event.preventDefault?.()
          setDetailDragging(true)
          document.body.classList.add('rdw-pane-resizing')
          const liveWidth = splitNodeRef.current?.getBoundingClientRect?.().width
          const dragArea = Number(liveWidth) > 0 ? Math.round(liveWidth) : splitWidth
          beginDrag({
            axis: 'x',
            sign: -1,
            startCoord: Number(event.clientX),
            startValue: clampDetailWidth(detailWidth, dragArea),
            clamp: (value) => clampDetailWidth(value, dragArea),
            apply: setDetailWidth,
            commit: (value) => saveView({ detailWidth: value }),
            target: event.currentTarget ?? null,
            pointerId: typeof event.pointerId === 'number' ? event.pointerId : null,
          })
        },
        [beginDrag, detailWidth, splitWidth, splitNodeRef, saveView],
      )

      const resetDetailWidth = useCallback(() => {
        const next = clampDetailWidth(DETAIL_DEFAULT, splitWidth)
        setDetailWidth(next)
        saveView({ detailWidth: next })
      }, [splitWidth, saveView])

      /** 不用拖也能改：每次 ±40px（万一宿主把鼠标事件吃掉，这两个按钮照样管用）。 */
      const stepDetailWidth = useCallback(
        (delta) => {
          const next = clampDetailWidth(Math.max(1, clampDetailWidth(detailWidth, splitWidth) + delta), splitWidth)
          setDetailWidth(next)
          saveView({ detailWidth: next })
        },
        [detailWidth, splitWidth, saveView],
      )

      const stepDetailHeight = useCallback(
        (delta) => {
          const next = clampDetailHeight(Math.max(1, clampDetailHeight(detailHeight, splitHeight) + delta), splitHeight)
          setDetailHeight(next)
          saveView({ detailHeight: next })
        },
        [detailHeight, splitHeight, saveView],
      )

      /** 窄窗口上下堆叠时拖的是高度：向下拖详情变高，松手才存。 */
      const startDetailHeightDrag = useCallback(
        (event) => {
          if (typeof document === 'undefined') return
          event.preventDefault?.()
          setDetailHeightDragging(true)
          document.body.classList.add('rdw-pane-resizing')
          const liveHeight = splitNodeRef.current?.getBoundingClientRect?.().height
          const dragArea = Number(liveHeight) > 0 ? Math.round(liveHeight) : splitHeight
          beginDrag({
            axis: 'y',
            sign: 1,
            startCoord: Number(event.clientY),
            startValue: clampDetailHeight(detailHeight, dragArea),
            clamp: (value) => clampDetailHeight(value, dragArea),
            apply: setDetailHeight,
            commit: (value) => saveView({ detailHeight: value }),
            target: event.currentTarget ?? null,
            pointerId: typeof event.pointerId === 'number' ? event.pointerId : null,
          })
        },
        [beginDrag, detailHeight, splitHeight, splitNodeRef, saveView],
      )

      const resetDetailHeight = useCallback(() => {
        const next = clampDetailHeight(DETAIL_HEIGHT_DEFAULT, splitHeight)
        setDetailHeight(next)
        saveView({ detailHeight: next })
      }, [splitHeight, saveView])

      /** 横杠聚焦后按上下方向键也能调高度（每次 24px）。 */
      const onDetailHeightKeyDown = useCallback(
        (event) => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
          event.preventDefault()
          const next = clampDetailHeight(detailHeight + (event.key === 'ArrowUp' ? 24 : -24), splitHeight)
          setDetailHeight(next)
          saveView({ detailHeight: next })
        },
        [detailHeight, splitHeight, saveView],
      )

      /** 分隔条聚焦后按左右方向键也能调宽（每次 24px，存回配置）。 */
      const onDetailKeyDown = useCallback(
        (event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
          event.preventDefault()
          const next = clampDetailWidth(detailWidth + (event.key === 'ArrowLeft' ? 24 : -24), splitWidth)
          setDetailWidth(next)
          saveView({ detailWidth: next })
        },
        [detailWidth, splitWidth, saveView],
      )

      const load = useCallback(
        async (fresh = false) => {
          if (!tableKey) return
          setLoading(true)
          setFailure(null)
          try {
            const params = [`table=${encodeURIComponent(tableKey)}`]
            if (fresh) params.push('fresh=1')
            const result = await api(`/requirements?${params.join('&')}`)
            setData(result)
            if (result.error) setFailure({ message: result.error, detail: result.detail, command: result.command })
          } catch (error) {
            setFailure({ message: error.message })
          } finally {
            setLoading(false)
          }
        },
        [tableKey],
      )

      useEffect(() => {
        if (state?.configured || moduleOwned) load()
      }, [state?.configured, moduleOwned, load])

      useEffect(() => {
        if (!selectedId) return undefined
        let alive = true
        api('/skills')
          .then((result) => {
            if (alive) setSkills(result)
          })
          .catch(() => {})
        return () => {
          alive = false
        }
      }, [selectedId])

      const data = useMemo(() => (moduleOwned && wsInfo?.moduleSource?.tableId
        ? { ...rawData, source: wsInfo.moduleSource }
        : rawData), [rawData, moduleOwned, wsInfo])
      const schemaFields = schema?.fields ?? []
      const optionFields = useMemo(
        () => schemaFields.filter((field) => field.options?.length),
        [schemaFields],
      )
      const textFields = useMemo(
        () => schemaFields.filter((field) => !field.options?.length),
        [schemaFields],
      )
      const items = useMemo(() => applyOverrides(Array.isArray(data.items) ? data.items : [], overrides), [data.items, overrides])
      const activeFilters = view?.filters ?? []
      const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase()
        return items.filter((item) => {
          if (!matchesFilters(item, activeFilters)) return false
          if (!needle) return true
          return SEARCH_KEYS.some((key) => String(item[key] ?? '').toLowerCase().includes(needle))
        })
      }, [items, query, activeFilters])
      const selected = items.find((item) => item.id === selectedId) || null
      const groupField = view?.groupField || '状态'
      const listFields = useMemo(() => {
        if (view?.listFields?.length) return view.listFields
        return defaultListFields(schemaFields, items)
      }, [view, schemaFields, items])
      const modules = useMemo(() => buildModules(filtered, groupField, schemaFields, view), [filtered, groupField, schemaFields, view])
      // 卡片上展示的字段：按配置（最多 4 个），没配置就给一份常用的。
      const cardFieldList = useMemo(() => {
        const configured = (view?.cardFields ?? []).filter(Boolean)
        if (configured.length) return configured.slice(0, 4)
        const names = (schemaFields ?? []).map((field) => field.name)
        const picked = ['状态', '负责人', '优先级', '期望完成时间'].filter((name) => names.includes(name))
        return picked.length ? picked : names.slice(0, 3)
      }, [view?.cardFields, schemaFields])
      const visibleModules = modules.filter((module) => !(view?.hiddenModules ?? []).includes(module.key))
      const progressFieldValue = progressField || view?.groupField || '状态'
      const progress = useMemo(() => summarizeBuckets(items, progressFieldValue), [items, progressFieldValue])
      const itemRuns = (runs ?? []).filter((run) => run.recordId && run.recordId === selectedId)
      const selectedRunBadge = selected ? runBadge(selected, runs) : null
      // 宿主没有系统目录选择器时，用工作台自带的目录浏览器（放在状态列表末尾，别动前面的序号）
      const [dirPicker, setDirPicker] = useState(null)

      const saveSettings = async (patch) => {
        setToast('')
        try {
          // 模块里打开设置时，目录要写进「这个模块」，绝不能落到全局 settings：
          // 全局一变，所有没有自己目录的模块都会被带着一起改（就是串模块的原因）。
          let modulePatch = patch
          if (moduleKey && Object.hasOwn(patch, 'projectDir')) {
            const { projectDir: ownDir, ...rest } = patch
            modulePatch = rest
            await saveWorkspace(String(ownDir ?? ''))
          }
          if (Object.keys(modulePatch).length) {
            await api('/settings', { method: 'POST', body: JSON.stringify(modulePatch) })
            notifySettingsChanged(modulePatch)
          }
          await reloadState()
          await onSavedSettings?.(modulePatch)
          setToast('已保存')
          setShowSettings(false)
          load()
        } catch (error) {
          setFailure({ message: error.message })
        }
      }

      const chooseDirectory = async () => {
        if (uiWorkspace?.pickDirectory) {
          const picked = await uiWorkspace.pickDirectory()
          if (!picked) return
          await saveSettings({ projectDir: picked })
          return
        }
        // 起点用「这个模块」当前的目录，别拿全局目录当起点
        setDirPicker({ start: String(moduleDirNow || settings?.projectDir || '') })
      }

      const copyInstruction = async () => {
        if (!selected) return
        const text = instruction || buildInstruction(selected, { ...settings, projectDir: moduleDirNow }, skills, resolveExpertPick(settings, expertData))
        setInstruction(text)
        setInstruction(text)
        try {
          await navigator.clipboard.writeText(text)
          setToast('开发指令已复制，粘贴到左侧 AI 对话即可开工；这条任务在执行记录里只留一条（再点一次会更新它，不会多出一条）')
        } catch {
          setToast('剪贴板不可用，请手动全选复制下面的指令；这条任务的执行记录只留一条')
        }
        await handOff(selected, '已复制开发指令', tableKey, moduleDirNow)
      }

      /** 回写飞书一律先弹页面确认，确认后才真的写。 */
      const askWriteBack = (recordId, status, field, title) => {
        if (table?.readOnly) return
        const type = (schemaFields ?? []).find((entry) => entry.name === field)?.type ?? ''
        setPendingWrite({ recordId, status, field: field || groupField, fieldType: type, title: title || '', kind: 'status' })
        setFailure(null)
      }

      const confirmWriteBack = async () => {
        const pending = pendingWrite
        if (!pending) return
        setPendingWrite(null)
        try {
          await api('/requirement/status', {
            method: 'POST',
            body: JSON.stringify({ tableKey, recordId: pending.recordId, status: pending.status, field: pending.field, fieldType: pending.fieldType }),
          })
          setToast(`已把「${pending.field}」回写为「${pending.status}」`)
        } catch (error) {
          setFailure({ message: `回写飞书失败：${error.message}`, detail: error.payload?.detail, command: error.payload?.command || error.payload?.hint })
        }
      }

      const writeBack = async (status) => {
        if (!selected) return
        askWriteBack(selected.id, status, view?.groupField || '状态', selected.title)
      }

      const cellText = (item, field) => {
        const raw = field === '需求标题' ? item.title : item.fields?.[field]
        return formatCellValue(raw).replace(/\s+/g, ' ').trim()
      }

      const copyList = async () => {
        const header = listFields.join(' | ')
        const lines = filtered.map((item, index) => `${index + 1}. ` + listFields.map((field) => cellText(item, field).slice(0, 240)).join(' | '))
        const text = [`需求清单（${filtered.length} 条 · 来源：${data.source?.label ?? '手动配置'}${groupField ? ` · 分组字段：${groupField}` : ''}）`, '', header, ...lines].join('\n')
        try {
          await navigator.clipboard.writeText(text)
          setToast(`已复制 ${filtered.length} 条需求清单（可直接贴给 AI）`)
        } catch {
          setFailure({ message: '剪贴板不可用，无法复制清单' })
        }
      }

      const toggleModuleFlag = (flag, key) => {
        const current = view?.[flag] ?? []
        const next = current.includes(key) ? current.filter((item) => item !== key) : [...current, key]
        saveView({ [flag]: next })
      }

      const dropCard = async (targetKey) => {
        const item = drag?.type === 'card' ? items.find((entry) => entry.id === drag.id) : null
        setDrag(null)
        setDropTarget('')
        if (!item || targetKey === '（未填写）') return
        if (recordValue(item, groupField) === targetKey) return
        setOverrides((prev) => ({ ...prev, [item.id]: { ...(prev[item.id] ?? {}), [groupField]: targetKey } }))
        if (!view?.writeBackOnDrag) {
          setToast(`已在页面上把「${item.title}」移到「${targetKey}」（未回写飞书）`)
          return
        }
        askWriteBack(item.id, targetKey, groupField, item.title)
      }

      const dropModule = (targetKey) => {
        const from = drag?.type === 'module' ? drag.key : ''
        setDrag(null)
        setDropTarget('')
        if (!from || from === targetKey) return
        const order = modules.map((module) => module.key).filter((key) => key !== from)
        const index = order.indexOf(targetKey)
        order.splice(index < 0 ? order.length : index, 0, from)
        saveView({ moduleOrder: order })
      }

      if (showSettings || !state?.configured) {
        const settingsView = h(SettingsView, {
          settings,
          sources,
          failure: failure?.message,
          larkCli: state?.larkCli,
          chooseDirectory,
          onReloadSources: loadSources,
          onCancel: onCloseSettings ?? (() => setShowSettings(false)),
          onSave: saveSettings,
          // 带上模块身份：设置页里的「项目目录」要写进这个模块，不能落到全局 settings。
          // 首次配置（还没配好）时强制走全局设置，保证能完整配置需求来源。
          moduleKey: state?.configured ? moduleKey : '',
          moduleTitle: table?.label ?? moduleKey,
          moduleDir: moduleDirNow,
          // 需求3：界面小节 —— 显示/隐藏飞书文档模块（写全局 view 顶层字段）
          showDocsModule,
          onToggleDocsModule: async (next) => {
            if (typeof saveGlobalView === 'function') await saveGlobalView({ showDocsModule: Boolean(next) })
          },
          // WeKnora 知识同步：全局配置（view 顶层 weknoraSync）+ 保存（写 view.weknoraSync）
          weknoraSync: globalWeknoraSync,
          onSaveWeknoraSync: async (sync) => {
            if (typeof saveGlobalView === 'function') await saveGlobalView({ weknoraSync: sync })
          },
        })
        // 设置页是「提前 return」的独立分支：目录选择弹窗必须挂在这一层，
        // 否则在设置页点「选择项目目录」只改状态、弹窗永远不渲染（v4.5.3 修的回归）。
        return dirPicker
          ? h(
              React.Fragment,
              null,
              settingsView,
              h(DirectoryPickerDialog, {
                initialPath: dirPicker.start,
                onPick: (dir) => {
                  // 有模块身份就只写这个模块；设置页（没有模块身份）才写全局项目目录。
                  const resolve = dirPicker.resolve
                  setDirPicker(null)
                  if (typeof resolve === 'function') resolve(dir)
                  else void saveSettings({ projectDir: dir })
                },
                onClose: () => {
                  const resolve = dirPicker.resolve
                  setDirPicker(null)
                  if (typeof resolve === 'function') resolve('')
                },
              }),
            )
          : settingsView
      }

      return h(
        'div',
        { className: 'rdw-body' },
        h(
          'div',
          { className: 'rdw-head' },
          h('h2', null, table?.label ?? '数据表'),
          h('span', { className: 'rdw-count' }, loading ? '读取中…' : `${filtered.length} / ${items.length} 条`),
          data.source?.label ? h(Chip, { tone: data.source.configPath ? 'ok' : '' }, data.source.tableName || data.source.label) : null,
          h(
            'span',
            { className: 'rdw-seg' },
            h('button', { className: 'rdw-btn', 'aria-pressed': mode === 'list' ? 'true' : 'false', onClick: () => setMode('list') }, '汇总清单'),
            h('button', { className: 'rdw-btn', 'aria-pressed': mode === 'board' ? 'true' : 'false', onClick: () => setMode('board') }, '卡片看板'),
            h('button', { className: 'rdw-btn', 'aria-pressed': mode === 'progress' ? 'true' : 'false', onClick: () => setMode('progress') }, '进度'),
          ),
          h('span', { className: 'rdw-grow' }),
          h(
            'button',
            { className: 'rdw-btn', 'aria-pressed': showConfig ? 'true' : 'false', onClick: () => setShowConfig(!showConfig) },
            activeFilters.length ? `筛选与分组（${activeFilters.length}）` : '筛选与分组',
          ),
          h('button', { className: 'rdw-btn', onClick: () => load(true), disabled: loading }, '刷新'),
          // 收起详情后，把「展开」放在页头 —— 一眼能看见怎么回来，选中的记录还在。
          detailCollapsed && selected
            ? h(
                'button',
                {
                  className: 'rdw-btn',
                  'aria-expanded': 'false',
                  title: `展开记录详情栏：${selected.title}`,
                  onClick: () => setDetailCollapsedSaved(false),
                },
                `展开详情 · ${String(selected.title ?? '').slice(0, 12)}${String(selected.title ?? '').length > 12 ? '…' : ''}`,
              )
            : null,
          h('button', { className: 'rdw-btn', onClick: () => setShowSettings(true), title: '只设置这个模块自己的东西；全局参数去左侧「⚙️ 设置」' }, '模块设置'),
          moduleKey
            ? h(
                'button',
                {
                  className: 'rdw-btn',
                  title: `这里是「${wsInfo?.projectDir || settings.projectDir || '跟随当前项目'}」；只改这个模块，别的模块不动`,
                  'aria-label': '改这个模块的工作区',
                  onClick: () => setWalletOpen(true),
                },
                `📁 ${String(wsInfo?.projectDir || settings.projectDir || '未选项目').split(/[\\/]/).filter(Boolean).pop() || '未选项目'}`,
              )
            : null,
        ),
        h(
          'div',
          { className: `rdw-split${selected ? ' has-detail' : ''}${detailFull ? ' is-detail-full' : ''}${detailCollapsed ? ' is-detail-collapsed' : ''}${detailStacked ? ' is-stacked' : ''}`, ref: splitRef },
          h(
            'div',
            { className: 'rdw-col rdw-col-list' },
            h(
              'div',
              { className: 'rdw-scroll is-fill' },
              showConfig
            ? h(ViewConfigPanel, {
                schema: schemaFields,
                optionFields,
                textFields,
                view,
                modules,
                onSave: saveView,
                onClose: () => setShowConfig(false),
              })
            : null,
          data.warning ? h('div', { className: 'rdw-note', style: { marginBottom: 8 } }, data.warning) : null,
          failure
            ? h(
                'div',
                { className: 'rdw-error' },
                h('div', null, failure.message),
                failure.detail ? h('pre', { className: 'rdw-pre' }, failure.detail) : null,
                failure.command ? h('div', { className: 'rdw-note' }, `命令：${failure.command}`) : null,
                h('div', { style: { marginTop: 8 } }, h('button', { className: 'rdw-btn', onClick: load }, '重试')),
              )
            : null,
          h(
            'div',
            { className: 'rdw-toolbar' },
            h('input', {
              className: 'rdw-input',
              placeholder: '搜索标题 / 编号 / 状态 / 负责人',
              value: query,
              onChange: (event) => setQuery(event.target.value),
              spellCheck: false,
            }),
            mode === 'list' ? h('button', { className: 'rdw-btn', onClick: copyList, disabled: !filtered.length }, '复制清单') : null,
            mode === 'board' && (view?.hiddenModules ?? []).length
              ? h('button', { className: 'rdw-btn', onClick: () => saveView({ hiddenModules: [] }) }, `恢复隐藏模块（${(view?.hiddenModules ?? []).length}）`)
              : null,
            toast ? h('span', { className: 'rdw-note' }, toast) : null,
          ),
          mode === 'list'
            ? !filtered.length && !failure && !loading
              ? h('div', { className: 'rdw-empty' }, emptyTableText(table, items.length > 0, data?.configured ? '' : (data?.message ?? '')))
              : h(
                  'div',
                  { className: 'rdw-tablewrap is-fill' },
                  h(
                    'table',
                    { className: 'rdw-table' },
                    h('thead', null, h('tr', null, ...listFields.map((field) => h('th', { key: field }, field)))),
                    h(
                      'tbody',
                      null,
                      ...filtered.map((item) =>
                        h(
                          'tr',
                          {
                            key: item.id || item.title,
                            className: item.id === selectedId ? 'is-selected' : '',
                            onClick: () => {
                              setSelectedId(item.id)
                              setDetailCollapsed(false)
                              setInstruction('')
                              setToast('')
                            },
                          },
                          ...listFields.map((field) => h('td', { key: field, title: cellText(item, field) }, cellText(item, field) || '—')),
                        ),
                      ),
                    ),
                  ),
                )
            : null,
          mode === 'board'
            ? visibleModules.length
              ? h(
                  'div',
                  { className: 'rdw-board' },
                  ...visibleModules.map((module) => {
                    const collapsed = (view?.collapsedModules ?? []).includes(module.key)
                    return h(
                      'section',
                      {
                        key: module.key,
                        className: `rdw-module${dropTarget === module.key ? ' is-drop' : ''}`,
                        onDragOver: (event) => {
                          if (!drag) return
                          event.preventDefault()
                          setDropTarget(module.key)
                        },
                        onDragLeave: () => setDropTarget(''),
                        onDrop: (event) => {
                          event.preventDefault()
                          if (drag?.type === 'module') dropModule(module.key)
                          else dropCard(module.key)
                        },
                      },
                      h(
                        'header',
                        {
                          className: 'rdw-module-head',
                          draggable: true,
                          onDragStart: () => setDrag({ type: 'module', key: module.key }),
                          onDragEnd: () => {
                            setDrag(null)
                            setDropTarget('')
                          },
                        },
                        h('span', { className: 'rdw-handle', title: '拖动模块排序' }, '⠿'),
                        h('strong', null, module.key),
                        h('span', { className: 'rdw-count' }, `${module.items.length} 条`),
                        h('span', { className: 'rdw-grow' }),
                        h('button', { className: 'rdw-btn', onClick: () => toggleModuleFlag('collapsedModules', module.key) }, collapsed ? '展开' : '折叠'),
                        h('button', { className: 'rdw-btn', onClick: () => toggleModuleFlag('hiddenModules', module.key) }, '隐藏'),
                      ),
                      collapsed
                        ? null
                        : h(
                            'div',
                            { className: 'rdw-cards' },
                            ...module.items.map((item) => {
                              const badge = runBadge(item, runs)
                              return h(
                                'article',
                                {
                                  key: item.id || item.title,
                                  className: `rdw-kcard${item.id === selectedId ? ' is-selected' : ''}${drag?.type === 'card' && drag.id === item.id ? ' is-dragging' : ''}`,
                                  title: item.title,
                                  draggable: true,
                                  onDragStart: () => setDrag({ type: 'card', id: item.id }),
                                  onDragEnd: () => {
                                    setDrag(null)
                                    setDropTarget('')
                                  },
                                  onClick: () => {
                                    setSelectedId(item.id)
                                    setDetailCollapsed(false)
                                    setInstruction('')
                                    setToast('')
                                  },
                                },
                                badge
                                  ? h(
                                      'span',
                                      {
                                        className: `rdw-kcard-badge tone-${badge.tone}`,
                                        title: `${badge.label}｜执行记录 ${badge.count} 次｜${formatTime(badge.at)}${badge.note ? `｜${badge.note}` : ''}`,
                                      },
                                      h('b', null, badge.label),
                                      badge.count > 1 ? h('span', null, `×${badge.count}`) : null,
                                    )
                                  : null,
                                h('div', { className: 'rdw-item-title' }, item.title),
                                h(
                                  'div',
                                  { className: 'rdw-card-fields' },
                                  ...cardFieldList.map((field) =>
                                    h(
                                      'div',
                                      { key: field, className: 'rdw-card-field' },
                                      h('span', { className: 'rdw-card-field-label', title: field }, field),
                                      h('span', { className: 'rdw-card-field-value', title: cellText(item, field) || '—' }, cellText(item, field) || '—'),
                                    ),
                                  ),
                                ),
                              )
                            }),
                          ),
                    )
                  }),
                )
              : h('div', { className: 'rdw-empty' }, emptyTableText(table, items.length > 0, data?.configured ? '' : (data?.message ?? '')))
            : null,
          mode === 'progress'
            ? h(
                'div',
                { className: 'rdw-progress' },
                h(
                  'div',
                  { className: 'rdw-toolbar' },
                  h('span', { className: 'rdw-note' }, '进度字段'),
                  h(
                    'select',
                    { className: 'rdw-input', value: progressFieldValue, onChange: (event) => setProgressField(event.target.value) },
                    ...schemaFields.map((field) => h('option', { key: field.name, value: field.name }, field.name)),
                  ),
                  h('span', { className: 'rdw-count' }, `${progress.total} 条 · 完成 ${progress.percent}%`),
                ),
                h('div', { className: 'rdw-bar' }, h('i', { style: { width: `${progress.percent}%` } })),
                ...progress.buckets.map((bucket) =>
                  h(
                    'div',
                    { key: bucket.value, className: 'rdw-barrow' },
                    h('span', { className: 'rdw-barlabel', title: bucket.value }, bucket.value),
                    h('div', { className: 'rdw-bar' }, h('i', { style: { width: `${progress.total ? Math.round((bucket.count / progress.total) * 100) : 0}%` } })),
                    h('span', { className: 'rdw-count' }, String(bucket.count)),
                  ),
                ),
                progress.buckets.length ? null : h('div', { className: 'rdw-empty' }, '这张表里还没有可统计的数据'),
                h('div', { className: 'rdw-note', style: { marginTop: 10 } }, '进度按上面这个字段统计；换成「状态」「单测状态」「联调状态」可以看不同口径。'),
              )
            : null,
            ),
          ),
          // 左右并排：竖杠拖宽度（选「上下排」时它被 CSS 换成下面的横杠，不占位也点不到）
          selected && !detailCollapsed && !detailFull
            ? h('div', {
                className: `rdw-pane-resizer${detailDragging ? ' is-active' : ''}`,
                role: 'separator',
                'aria-orientation': 'vertical',
                'aria-label': '调整记录详情栏宽度',
                tabIndex: 0,
                title: `拖动调整详情宽度（当前 ${clampDetailWidth(detailWidth, splitWidth)}px，内容区 ${Math.round(splitWidth)}px；双击恢复 ${DETAIL_DEFAULT}px，聚焦后按左右方向键也可调整）`,
                onMouseDown: startDetailDrag,
                onPointerDown: startDetailDrag,
                onDoubleClick: resetDetailWidth,
                onKeyDown: onDetailKeyDown,
              })
            : null,
          // 上下排：横杠拖的是详情高度；并排时它被 CSS 藏掉
          selected && !detailCollapsed && !detailFull
            ? h('div', {
                className: `rdw-pane-resizer-v${detailHeightDragging ? ' is-active' : ''}`,
                role: 'separator',
                'aria-orientation': 'horizontal',
                'aria-label': '调整记录详情栏高度',
                tabIndex: 0,
                title: `上下拖动调整详情高度（当前 ${clampDetailHeight(detailHeight, splitHeight)}px；双击恢复 ${DETAIL_HEIGHT_DEFAULT}px，聚焦后按上下方向键也可调整）`,
                onMouseDown: startDetailHeightDrag,
                onPointerDown: startDetailHeightDrag,
                onDoubleClick: resetDetailHeight,
                onKeyDown: onDetailHeightKeyDown,
              })
            : null,
          selected && !detailCollapsed
            ? h(
                'div',
                { className: 'rdw-col rdw-col-detail is-sized', style: { '--rdw-detail-w': `${clampDetailWidth(detailWidth, splitWidth)}px`, '--rdw-detail-h': `${clampDetailHeight(detailHeight, splitHeight)}px` }, 'aria-label': `记录详情：${selected.title}` },
                h(
                  'div',
                  { className: 'rdw-toolbar', style: { paddingTop: 10, paddingBottom: 8 } },
                  h('span', { className: 'rdw-note' }, '记录详情'),
                  // 宽度/高度都能点着改（拖不动时的保底）；「上下排」时由 CSS 换成调高度那一组
                  detailFull
                    ? null
                    : h(
                        'span',
                        { className: 'rdw-seg rdw-detail-widthctl', title: `详情栏宽度 ${detailWidthNow}px（可调 ${detailWidthMin}~${detailWidthMax}px；也可以直接拖左边那条竖线）` },
                        h('button', { className: 'rdw-btn', onClick: () => stepDetailWidth(-40), disabled: detailWidthNow <= detailWidthMin, title: detailWidthNow <= detailWidthMin ? '已经最窄了（列表还要留位置）' : '详情窄一点（-40px）' }, '－'),
                        h('span', { className: 'rdw-note' }, `${detailWidthNow}px`),
                        h('button', { className: 'rdw-btn', onClick: () => stepDetailWidth(40), disabled: detailWidthNow >= detailWidthMax, title: detailWidthNow >= detailWidthMax ? `已经最宽了（内容区 ${Math.round(splitWidth)}px 就这么大，把窗口拉宽还能再宽）` : '详情宽一点（+40px）' }, '＋'),
                      ),
                  detailFull
                    ? null
                    : h(
                        'span',
                        { className: 'rdw-seg rdw-detail-heightctl', title: `详情栏高度 ${clampDetailHeight(detailHeight, splitHeight)}px（可调 ${clampDetailHeight(1, splitHeight)}~${clampDetailHeight(99999, splitHeight)}px；也可以拖上面的横线）` },
                        h('button', { className: 'rdw-btn', onClick: () => stepDetailHeight(-40), title: '详情矮一点（-40px）' }, '－'),
                        h('span', { className: 'rdw-note' }, `高 ${clampDetailHeight(detailHeight, splitHeight)}px`),
                        h('button', { className: 'rdw-btn', onClick: () => stepDetailHeight(40), title: '详情高一点（+40px）' }, '＋'),
                      ),
                  selectedRunBadge
                    ? h('span', { className: `rdw-kcard-badge tone-${selectedRunBadge.tone}`, style: { position: 'static' } }, h('b', null, selectedRunBadge.label), selectedRunBadge.count > 1 ? h('span', null, `×${selectedRunBadge.count}`) : null)
                    : null,
                  h('span', { className: 'rdw-grow' }),
                  h(
                    'button',
                    {
                      className: 'rdw-btn',
                      'aria-pressed': detailStacked ? 'true' : 'false',
                      title: detailStacked ? '回到左右并排（拖左边那条竖线改宽度）' : '改成上下排（详情在下面，拖横线改高度）',
                      onClick: () => setDetailStackedSaved(!detailStacked),
                    },
                    detailStacked ? '并排' : '上下排',
                  ),
                  h(
                    'button',
                    {
                      className: 'rdw-btn',
                      'aria-pressed': detailFull ? 'true' : 'false',
                      title: detailFull ? '回到左右并排（列表回来，可拖宽度）' : '让详情占满内容区（列表先让位）',
                      onClick: () => setDetailFullSaved(!detailFull),
                    },
                    detailFull ? '并排' : '占满',
                  ),
                  h('button', { className: 'rdw-btn', onClick: () => setDetailCollapsedSaved(true), title: '只收起详情栏（选中的记录留着，列表恢复整宽，右侧对话照用）', 'aria-expanded': 'true' }, '收起'),
                  h('button', { className: 'rdw-btn', onClick: () => setSelectedId(''), title: '关掉详情，并取消选中这条记录' }, '关闭'),
                ),
                h(
                  'div',
                  { className: 'rdw-scroll' },
                  detailFull
                    ? h('div', { className: 'rdw-note', style: { marginBottom: 8 } }, '详情占满中（列表已让位）；点「并排」回到左右分栏，那时可以拖宽度')
                    : null,
                  h(DetailView, {
                    item: selected,
                    settings,
                    toast,
                    instruction,
                    setInstruction,
                    copyInstruction,
                    writeBack: table?.readOnly ? null : writeBack,
                    chooseDirectory,
                    runs: itemRuns,
                    onUpdateRun,
                    expertData,
                    reloadExperts,
                    saveSettings,
                    setToast,
                    service,
                    module,
                    saveModules,
                    allModules,
                    moduleDir: moduleDirNow,
                    onClose: null,
                    // WeKnora 知识同步：全局配置（view 顶层）+ 保存（写 view.weknoraSync）
                    globalView: { weknoraSync: globalWeknoraSync },
                    saveGlobalView,
                  }),
                ),
              )
            : null,
          pendingWrite
            ? h(
                'div',
                { className: 'rdw-mask', role: 'presentation', onClick: () => setPendingWrite(null) },
                h(
                  'div',
                  { className: 'rdw-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '确认回写飞书', style: { width: 'min(460px,92vw)' }, onClick: (event) => event.stopPropagation() },
                  h('div', { className: 'rdw-modal-head' }, h('strong', null, '确认回写飞书'), h('span', { className: 'rdw-grow' }), h('button', { className: 'rdw-btn', onClick: () => setPendingWrite(null) }, '取消')),
                  h('div', { className: 'rdw-note', style: { marginBottom: 8 } }, '这一步会真的改动飞书多维表格里的数据。'),
                  h('div', { className: 'rdw-field' }, h('span', { className: 'rdw-field-label' }, '记录'), h('span', { className: 'rdw-field-value' }, pendingWrite.title || pendingWrite.recordId)),
                  h('div', { className: 'rdw-field' }, h('span', { className: 'rdw-field-label' }, '字段'), h('span', { className: 'rdw-field-value' }, pendingWrite.field)),
                  h('div', { className: 'rdw-field' }, h('span', { className: 'rdw-field-label' }, '新值'), h('span', { className: 'rdw-field-value' }, pendingWrite.status)),
                  h('div', { className: 'rdw-toolbar', style: { marginTop: 12 } },
                    h('button', { className: 'rdw-btn is-primary', onClick: confirmWriteBack }, '确认写回飞书'),
                    h('button', { className: 'rdw-btn', onClick: () => setPendingWrite(null) }, '先不改'),
                  ),
                ),
              )
            : null,
          dirPicker
            ? h(DirectoryPickerDialog, {
                initialPath: dirPicker.start,
                onPick: (dir) => {
                  setDirPicker(null)
                  // 这里是「这个模块」的目录：只写模块自己的记录，别动全局项目设置。
                  if (!moduleKey) {
                    setToast('这个模块还没有自己的数据来源，先点左栏模块名旁的 🔗 配一张表')
                    return
                  }
                  void saveWorkspace(dir).then(() => {
                    setToast(`已把「${table?.label ?? moduleKey}」的工作区设为 ${dir}（其他模块不变）`)
                    setWalletOpen(true)
                  }).catch((error) => setToast(`改工作区失败：${error.message}`))
                },
                onClose: () => setDirPicker(null),
              })
            : null,
          walletOpen
            ? h(WorkspaceDialog, {
                moduleKey,
                moduleTitle: table?.label ?? moduleKey,
                data: wsInfo,
                chooseDirectory: (start) => new Promise((resolve) => {
                  setDirPicker({ start: String(start ?? ''), resolve })
                }),
                onSave: async (projectDir) => {
                  await saveWorkspace(projectDir)
                  setToast(projectDir ? `已把「${table?.label ?? moduleKey}」的工作区设为 ${projectDir}` : '已改为跟随当前项目')
                  await load(true)
                },
                onClose: () => setWalletOpen(false),
              })
            : null,
        ),
      )
    }

    /** 页面配置：分组字段、卡片摘要、汇总清单列、按表字段的筛选条件、拖拽是否回写。 */
    function ViewConfigPanel({ schema, optionFields, textFields, view, modules, onSave, onClose }) {
      const [draft, setDraft] = useState(() => ({ ...(view ?? {}) }))
      useEffect(() => {
        setDraft({ ...(view ?? {}) })
      }, [view])
      const filters = draft.filters ?? []
      const setFilter = (index, patch) => {
        setDraft({ ...draft, filters: filters.map((filter, position) => (position === index ? { ...filter, ...patch } : filter)) })
      }
      const optionsOf = (name) => optionFields.find((field) => field.name === name)?.options ?? []
      return h(
        'div',
        { className: 'rdw-card rdw-config' },
        h(
          'div',
          { className: 'rdw-toolbar' },
          h('strong', null, '页面配置'),
          h('span', { className: 'rdw-note' }, '改完点保存，配置会存到工作台数据目录，下次打开一致'),
          h('span', { className: 'rdw-grow' }),
          h('button', { className: 'rdw-btn primary', onClick: () => { onSave(draft); onClose() } }, '保存配置'),
          h('button', { className: 'rdw-btn', onClick: onClose }, '收起'),
        ),
        h(
          'div',
          { className: 'rdw-cfg-grid' },
          h(
            'label',
            { className: 'rdw-field' },
            h('span', null, '分组字段（卡片看板按它分模块）'),
            h(
              'select',
              { className: 'rdw-input', value: draft.groupField ?? '', onChange: (event) => setDraft({ ...draft, groupField: event.target.value }) },
              ...schema.map((field) => h('option', { key: field.name, value: field.name }, field.name)),
            ),
          ),
          h(
            'label',
            { className: 'rdw-field' },
            h('span', null, '卡片摘要字段'),
            h(
              'select',
              { className: 'rdw-input', value: draft.cardSummaryField ?? '', onChange: (event) => setDraft({ ...draft, cardSummaryField: event.target.value }) },
              h('option', { value: '' }, '（默认：原始需求）'),
              ...textFields.map((field) => h('option', { key: field.name, value: field.name }, field.name)),
            ),
          ),
        ),
        h(
          'div',
          { className: 'rdw-field' },
          h('span', null, `卡片上展示哪些字段（已选 ${(draft.cardFields ?? []).length || '自动'}，最多 4 个）`),
          h(
            'div',
            { className: 'rdw-checks' },
            ...schema.map((field) =>
              h(
                'label',
                { key: field.name, className: 'rdw-checkrow' },
                h('input', {
                  type: 'checkbox',
                  checked: (draft.cardFields ?? []).includes(field.name),
                  onChange: () => {
                    const current = draft.cardFields ?? []
                    setDraft({
                      ...draft,
                      cardFields: current.includes(field.name) ? current.filter((name) => name !== field.name) : [...current, field.name],
                    })
                  },
                }),
                h('span', null, field.name),
              ),
            ),
          ),
          h('div', { className: 'rdw-note' }, '按勾选顺序展示（先勾的在前）；空着就自动显示：状态、负责人、优先级、期望完成时间。'),
        ),
        h(
          'div',
          { className: 'rdw-field' },
          h('span', null, `汇总清单显示哪些列（已选 ${(draft.listFields ?? []).length || '自动'}）`),
          h(
            'div',
            { className: 'rdw-checks' },
            ...schema.map((field) =>
              h(
                'label',
                { key: field.name, className: 'rdw-checkrow' },
                h('input', {
                  type: 'checkbox',
                  checked: (draft.listFields ?? []).includes(field.name),
                  onChange: () => {
                    const current = draft.listFields ?? []
                    setDraft({
                      ...draft,
                      listFields: current.includes(field.name) ? current.filter((name) => name !== field.name) : [...current, field.name],
                    })
                  },
                }),
                h('span', null, field.name),
              ),
            ),
          ),
        ),
        h(
          'label',
          { className: 'rdw-checkrow' },
          h('input', {
            type: 'checkbox',
            checked: Boolean(draft.writeBackOnDrag),
            onChange: (event) => setDraft({ ...draft, writeBackOnDrag: event.target.checked }),
          }),
          h('span', null, `拖动卡片换模块时，同时把「${draft.groupField || '状态'}」回写飞书`),
        ),
        h('div', { className: 'rdw-toolbar', style: { marginTop: 12 } }, h('strong', null, '筛选条件（按这张表的字段）')),
        filters.length
          ? null
          : h('div', { className: 'rdw-note', style: { marginBottom: 8 } }, '还没有筛选条件，下面加一条即可（例如 状态 = 待开发）。'),
        ...filters.map((filter, index) =>
          h(
            'div',
            { key: `${filter.field}-${index}`, className: 'rdw-filterrow' },
            h(
              'select',
              { className: 'rdw-input', value: filter.field, onChange: (event) => setFilter(index, { field: event.target.value, values: [], text: '' }) },
              ...schema.map((field) => h('option', { key: field.name, value: field.name }, field.name)),
            ),
            optionsOf(filter.field).length
              ? h(
                  'div',
                  { className: 'rdw-checks' },
                  ...optionsOf(filter.field).map((option) =>
                    h(
                      'button',
                      {
                        key: option,
                        className: 'rdw-btn',
                        'aria-pressed': (filter.values ?? []).includes(option) ? 'true' : 'false',
                        onClick: () =>
                          setFilter(index, {
                            values: (filter.values ?? []).includes(option)
                              ? (filter.values ?? []).filter((value) => value !== option)
                              : [...(filter.values ?? []), option],
                          }),
                      },
                      option,
                    ),
                  ),
                )
              : h('input', {
                  className: 'rdw-input',
                  placeholder: '包含文本',
                  value: filter.text ?? '',
                  onChange: (event) => setFilter(index, { text: event.target.value }),
                }),
            h('button', { className: 'rdw-btn', onClick: () => setDraft({ ...draft, filters: filters.filter((_, position) => position !== index) }) }, '删除'),
          ),
        ),
        h(
          'button',
          { className: 'rdw-btn', onClick: () => setDraft({ ...draft, filters: [...filters, { field: schema[0]?.name ?? '状态', values: [], text: '' }] }) },
          '＋ 添加筛选条件',
        ),
        h(
          'div',
          { className: 'rdw-note', style: { marginTop: 8 } },
          `当前分组：${draft.groupField || '状态'}　·　模块数：${modules.length}　·　列数：${(draft.listFields ?? []).length || '自动'}`,
        ),
      )
    }

    /**
     * 外部接口调用日志页（独立一级页面）：展示工作台对 WeKnora / 飞书 lark-cli 的每次调用。
     * 支持筛选（输出方/成功失败/关键词/日期）、行详情、导出 CSV、清空、保留天数设置。
     */
    function LogsView({ onClose }) {
      const [data, setData] = useState({ items: [], count: 0, retentionDays: 30, today: '' })
      const [loading, setLoading] = useState(false)
      const [failure, setFailure] = useState('')
      const [targets, setTargets] = useState([]) // 输出方可多选，空=全部
      const [results, setResults] = useState([]) // 结果可多选，空=全部
      const [keyword, setKeyword] = useState('')
      const [from, setFrom] = useState('')
      const [to, setTo] = useState('')
      const [selected, setSelected] = useState(null)
      const [retentionDraft, setRetentionDraft] = useState('')
      const [toast, setToast] = useState('')

      const toggleIn = (list, setList, value) => setList(list.includes(value) ? list.filter((v) => v !== value) : [...list, value])

      const load = useCallback(async () => {
        setLoading(true)
        setFailure('')
        try {
          const qs = new URLSearchParams()
          if (targets.length) qs.set('target', targets.join(','))
          if (results.length) qs.set('success', results.join(','))
          if (keyword.trim()) qs.set('keyword', keyword.trim())
          if (from) qs.set('from', from)
          if (to) qs.set('to', to)
          qs.set('limit', '500')
          const result = await api(`/logs?${qs.toString()}`)
          setData(result ?? { items: [], count: 0, retentionDays: 30 })
          if (retentionDraft === '') setRetentionDraft(String(result?.retentionDays ?? 30))
        } catch (error) {
          setFailure(String(error?.message ?? error))
        } finally {
          setLoading(false)
        }
      }, [targets, results, keyword, from, to, retentionDraft])

      useEffect(() => { void load() }, []) // 首次加载

      const exportCsv = () => {
        const esc = (v) => {
          const s = typeof v === 'string' ? v : JSON.stringify(v ?? '')
          return `"${String(s).replace(/"/g, '""')}"`
        }
        const header = ['调用时间', '输入方', '输出方', '接口地址', '请求参数', '响应结果', '成功失败', '耗时(ms)', '错误']
        const rows = (data.items ?? []).map((it) => [
          it.at, it.inputFrom, it.outputTo, it.endpoint,
          typeof it.request === 'string' ? it.request : JSON.stringify(it.request ?? ''),
          typeof it.response === 'string' ? it.response : JSON.stringify(it.response ?? ''),
          it.success ? '成功' : '失败', it.durationMs, it.error ?? '',
        ])
        const csv = '\uFEFF' + [header, ...rows].map((r) => r.map(esc).join(',')).join('\r\n')
        try {
          const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
          const url = URL.createObjectURL(blob)
          const a = document.createElement('a')
          a.href = url
          a.download = `external-calls-${data.today || ''}.csv`
          a.click()
          URL.revokeObjectURL(url)
        } catch (error) {
          setToast(`导出失败：${error?.message ?? error}`)
        }
      }

      const clearLogs = async () => {
        const ok = typeof window !== 'undefined' && typeof window.confirm === 'function'
          ? window.confirm('确定清空全部外部接口调用日志？此操作不可撤销。')
          : true
        if (!ok) return
        try {
          const r = await api('/logs/clear', { method: 'POST', body: JSON.stringify({}) })
          setToast(`已清空 ${r?.removed ?? 0} 个日志文件`)
          await load()
        } catch (error) {
          setToast(`清空失败：${error?.message ?? error}`)
        }
      }

      const saveRetention = async () => {
        const days = Number(retentionDraft)
        if (!Number.isFinite(days) || days < 1) { setToast('保留天数需 ≥ 1'); return }
        try {
          const r = await api('/logs/config', { method: 'POST', body: JSON.stringify({ retentionDays: days }) })
          setToast(`已保存，保留 ${r?.retentionDays ?? days} 天；超期日志已清理`)
          await load()
        } catch (error) {
          setToast(`保存失败：${error?.message ?? error}`)
        }
      }

      const fmtAt = (iso) => {
        if (!iso) return ''
        try { return new Date(iso).toLocaleString('zh-CN', { hour12: false }) } catch { return String(iso) }
      }
      const cell = (t) => String(t ?? '')
      const rows = data.items ?? []

      return h(
        'div',
        { className: 'rdw-body' },
        h('div', { className: 'rdw-head' },
          h('h2', null, '调用日志'),
          h('span', { className: 'rdw-count' }, loading ? '读取中…' : `${rows.length} 条`),
          h('span', { className: 'rdw-grow' }),
          h('button', { className: 'rdw-btn', onClick: () => load(), disabled: loading }, '刷新'),
          h('button', { className: 'rdw-btn', onClick: exportCsv, disabled: !rows.length }, '导出 CSV'),
          h('button', { className: 'rdw-btn', onClick: clearLogs }, '清空'),
          h('button', { className: 'rdw-btn', onClick: onClose }, '返回'),
        ),
        toast ? h('div', { className: 'rdw-note', style: { marginBottom: 6 } }, toast) : null,
        failure ? h('div', { className: 'rdw-error', role: 'alert' }, failure) : null,
        h('div', { className: 'rdw-card', style: { marginBottom: 10 } },
          h('div', { className: 'rdw-logfilters' },
            h('div', { className: 'rdw-logf rdw-logf-multi' }, h('span', null, '输出方（可多选）'),
              h('div', { className: 'rdw-chips' },
                h('button', { className: 'rdw-chip' + (targets.length === 0 ? ' is-on' : ''), onClick: () => setTargets([]) }, '全部'),
                h('button', { className: 'rdw-chip' + (targets.includes('weknora') ? ' is-on' : ''), onClick: () => toggleIn(targets, setTargets, 'weknora') }, 'WeKnora'),
                h('button', { className: 'rdw-chip' + (targets.includes('lark') ? ' is-on' : ''), onClick: () => toggleIn(targets, setTargets, 'lark') }, '飞书 lark-cli'),
              ),
            ),
            h('div', { className: 'rdw-logf rdw-logf-multi' }, h('span', null, '结果（可多选）'),
              h('div', { className: 'rdw-chips' },
                h('button', { className: 'rdw-chip' + (results.length === 0 ? ' is-on' : ''), onClick: () => setResults([]) }, '全部'),
                h('button', { className: 'rdw-chip' + (results.includes('true') ? ' is-on' : ''), onClick: () => toggleIn(results, setResults, 'true') }, '成功'),
                h('button', { className: 'rdw-chip' + (results.includes('false') ? ' is-on' : ''), onClick: () => toggleIn(results, setResults, 'false') }, '失败'),
              ),
            ),
            h('label', { className: 'rdw-logf' }, h('span', null, '开始日期'),
              h('input', { type: 'date', value: from, onChange: (e) => setFrom(e.target.value) }),
            ),
            h('label', { className: 'rdw-logf' }, h('span', null, '结束日期'),
              h('input', { type: 'date', value: to, onChange: (e) => setTo(e.target.value) }),
            ),
            h('label', { className: 'rdw-logf rdw-logf-wide' }, h('span', null, '关键词'),
              h('input', { placeholder: '接口地址 / 参数 / 响应内容', value: keyword, onChange: (e) => setKeyword(e.target.value) }),
            ),
            h('div', { className: 'rdw-logf-actions' },
              h('button', { className: 'rdw-btn', onClick: () => { setTargets([]); setResults([]); setKeyword(''); setFrom(''); setTo(''); setTimeout(() => load(), 0) } }, '重置'),
              h('button', { className: 'rdw-btn is-primary', onClick: () => load(), disabled: loading }, loading ? '查询中…' : '查询'),
            ),
          ),
          h('div', { className: 'rdw-note', style: { marginTop: 8 } }, '按天分文件存储；超过「日志保留天数」的旧日志会自动清理，保留天数在左侧「⚙️ 设置 → 日志与诊断」里配置。'),
        ),
        h('div', { className: 'rdw-split' + (selected ? ' has-detail' : '') },
          h('div', { className: 'rdw-col rdw-col-list' },
            h('div', { className: 'rdw-scroll is-fill' },
              h('div', { className: 'rdw-tablewrap is-fill' },
                h('table', { className: 'rdw-table' },
                  h('thead', null, h('tr', null,
                    h('th', null, '调用时间'), h('th', null, '输入方'), h('th', null, '输出方'),
                    h('th', null, '接口地址'), h('th', null, '结果'), h('th', null, '耗时'),
                  )),
                  h('tbody', null,
                    rows.length
                      ? rows.map((it) => h('tr', {
                          key: it.id,
                          className: selected && selected.id === it.id ? 'is-selected' : '',
                          onClick: () => setSelected(it),
                        },
                          h('td', null, fmtAt(it.at)),
                          h('td', null, cell(it.inputFrom)),
                          h('td', null, cell(it.outputTo)),
                          h('td', { title: cell(it.endpoint) }, cell(it.endpoint).slice(0, 60)),
                          h('td', null, it.success ? '✅ 成功' : `❌ 失败${it.error ? `：${String(it.error).slice(0, 24)}` : ''}`),
                          h('td', null, it.durationMs != null ? `${it.durationMs} ms` : ''),
                        ))
                      : h('tr', null, h('td', { colSpan: 6, style: { textAlign: 'center', color: 'var(--dsw-alias-label-secondary,#888)' } }, loading ? '读取中…' : '暂无日志（还没有外部接口调用记录）')),
                  ),
                ),
              ),
            ),
          ),
          selected
            ? h('div', { className: 'rdw-col rdw-col-detail' },
                h('div', { className: 'rdw-scroll is-fill' },
                  h('div', { className: 'rdw-card' },
                    h('div', { className: 'rdw-toolbar' }, h('h3', null, '调用详情'), h('span', { className: 'rdw-grow' }), h('button', { className: 'rdw-btn', onClick: () => setSelected(null) }, '关闭')),
                    h('div', { className: 'rdw-note' }, `调用时间：${fmtAt(selected.at)}`),
                    h('div', { className: 'rdw-note' }, `输入方：${selected.inputFrom ?? ''}`),
                    h('div', { className: 'rdw-note' }, `输出方：${selected.outputTo ?? ''}`),
                    h('div', { className: 'rdw-note' }, `接口地址：${selected.endpoint ?? ''}`),
                    h('div', { className: 'rdw-note' }, `结果：${selected.success ? '成功' : '失败'}　耗时：${selected.durationMs ?? '-'} ms　状态码：${selected.responseStatus ?? '-'}`),
                    selected.error ? h('div', { className: 'rdw-error' }, `错误：${selected.error}`) : null,
                    h('div', { style: { marginTop: 8 } }, h('strong', null, '请求参数')),
                    h('pre', { className: 'rdw-preview', style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 260, overflow: 'auto', fontSize: 12, margin: '4px 0 10px', padding: 8, borderRadius: 8, background: 'var(--dsw-alias-bg-base,#16181d)' } },
                      typeof selected.request === 'string' ? selected.request : JSON.stringify(selected.request ?? {}, null, 2)),
                    h('strong', null, '响应结果'),
                    h('pre', { className: 'rdw-preview', style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 360, overflow: 'auto', fontSize: 12, margin: '4px 0', padding: 8, borderRadius: 8, background: 'var(--dsw-alias-bg-base,#16181d)' } },
                      typeof selected.response === 'string' ? selected.response : JSON.stringify(selected.response ?? {}, null, 2)),
                  ),
                ),
              )
            : null,
        ),
      )
    }

    function SettingsView({ settings, sources, failure, onCancel, onSave, larkCli, chooseDirectory, onReloadSources, moduleKey = '', moduleTitle = '', moduleDir = '', onOpenModuleWorkspace, showDocsModule = false, onToggleDocsModule, weknoraSync, onSaveWeknoraSync }) {
      const [remoteSource, setRemoteSource] = useState(null)
      useEffect(() => {
        let live = true
        api('/project-source')
          .then((result) => { if (live) setRemoteSource(result) })
          .catch(() => { if (live) setRemoteSource(null) })
        return () => { live = false }
      }, [])
      const [link, setLink] = useState(settings.baseToken ? `${settings.baseToken} ${settings.tableId}` : '')
      const [tableId, setTableId] = useState(settings.tableId ?? '')
// 在某个模块里打开设置时，这一栏是「这个模块自己的目录」，不是全局项目目录。
      // 以前这里一律读全局 settings.projectDir 并写回 /settings —— 改一个模块，所有没有
      // 自己目录的模块都跟着变（moduleProjectDir 的规则是「模块没填就跟随全局」）。
      const [projectDir, setProjectDir] = useState(moduleKey ? String(moduleDir ?? '') : (settings.projectDir ?? ''))
      const [titleField, setTitleField] = useState(settings.titleField ?? '')
      const [statusField, setStatusField] = useState(settings.statusField ?? '')
      const [sourceName, setSourceName] = useState(settings.sourceName ?? '')
      const [flowTeamMode, setFlowTeamMode] = useState(String(settings.flowTeamMode ?? 'true') === 'true')
      const [logRetentionDays, setLogRetentionDays] = useState(String(settings.logRetentionDays ?? '30'))
      const [busy, setBusy] = useState(false)
      // 全局设置 vs 模块设置：moduleKey 为空 = 全局设置模块（左栏「设置」）；否则是这个模块自己的设置。
      const isGlobal = !moduleKey
      const detected = sources?.sources ?? []
      const chooseRoot = async () => {
        if (!chooseDirectory) return
        await chooseDirectory()
        if (onReloadSources) await onReloadSources()
      }
      return h(
        'div',
        { className: 'rdw-body' },
        h('div', { className: 'rdw-head' }, h('h2', null, isGlobal ? '全局设置' : '模块设置'), h('span', { className: 'rdw-grow' }), onCancel ? h('button', { className: 'rdw-btn', onClick: onCancel }, '返回') : null),
        h(
          'div',
          { className: 'rdw-scroll' },
          // ===== 模块设置：这个模块自己的项目目录 / 需求来源 / 字段映射 =====
          ...(!isGlobal ? [
          h(
            'div',
            { className: 'rdw-card' },
            h('h3', null, '1. 先选项目目录'),
            h('div', { className: 'rdw-note', style: { marginBottom: 4 } }, `这里是「${moduleTitle || moduleKey}」自己的工作区目录：只影响这个模块，其他模块保持各自的选择。`),
            h(Field, {
              label: '这个模块的项目目录（留空 = 跟随全局项目）',
              value: projectDir,
              placeholder: 'D:\\workspace\\your-project',
              onChange: setProjectDir,
            }),
            h('div', { className: 'rdw-toolbar', style: { marginTop: 6 } }, h('button', { className: 'rdw-btn', onClick: chooseRoot, disabled: !chooseDirectory }, '用系统目录选择器挑选')),
            h('div', { className: 'rdw-note' }, '选好项目后，「技能与规范」会扫描它的 skill；如果项目里已经有需求源配置，会自动认出来。'),
            h('div', { className: 'rdw-note' }, '优先读取项目根目录的 sino-skill-config.json，未配置的类别仍可使用旧的独立配置文件。'),
            // v4.5.3：选到「没有需求源配置」的目录时（比如换成了另一个工程），以前只会在原地打转，
            // 看起来像「保存后没返回」。现在明确说清楚为什么看板读不到表，并给两条出路。
            sources && !detected.length
              ? h(
                  'div',
                  { className: 'rdw-note', style: { marginTop: 6, color: 'var(--dsw-alias-label-danger,#ff6b6b)' } },
                  '没有检测到项目需求源（sino-skill-config.json 或 .requirement-sources.json）。要读取需求表，可配置项目需求源，或在下面手动填写表格链接。',
                )
              : null,
          ),
          h(
            'div',
            { className: 'rdw-card', style: { marginTop: 12 } },
            h('h3', null, '2. 需求来源'),
            failure ? h('div', { className: 'rdw-error', role: 'alert' }, failure) : null,
            detected.length
              ? h(
                  'div',
                  null,
                  h('div', { className: 'rdw-note', style: { marginBottom: 6 } }, `在项目里发现了需求源配置：${sources.path}`),
                  ...detected.map((source) =>
                    h(
                      'label',
                      { key: source.name, style: { display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 6, overflowWrap: 'anywhere' } },
                      h('input', {
                        type: 'radio',
                        name: 'rdw-source',
                        checked: sourceName === source.name,
                        onChange: () => setSourceName(source.name),
                      }),
                      h('span', null, `${source.name}${source.tableName ? ` · ${source.tableName}` : ''}`, h('span', { className: 'rdw-note', style: { display: 'block' } }, source.baseUrl || '（配置里没有 baseUrl）')),
                    ),
                  ),
                )
              : h('div', { className: 'rdw-note' }, '项目没有可选的需求源。'),
            h(Field, {
              label: '多维表格链接或 base_token（手动填写，选项目配置时也可留空）',
              value: link,
              placeholder: 'https://xxx.feishu.cn/base/xxxx?table=tblxxxx',
              onChange: setLink,
            }),
            remoteSource ? h(
              'div',
              { style: { marginBottom: 8 } },
              h('div', { className: 'rdw-note' }, remoteSource.baseUrl ? `项目已保存的链接：${remoteSource.baseUrl}` : '还没有为这个项目单独保存链接。填好后点「保存并拉取需求」会写入本项目的 sino-skill-config.json。'),
              remoteSource.baseUrl
                ? h('button', {
                    className: 'rdw-btn',
                    onClick: async () => {
                      try {
                        await api('/project-source', { method: 'POST', body: JSON.stringify({ baseUrl: '', projectDir }) })
                        await onSave({ projectDir: remoteSource.projectDir ?? projectDir })
                      } catch (error) {
                        setFailure(error.message)
                      }
                    },
                  }, '清除本项目链接')
                : null,
            ) : null,
            h(Field, { label: '表名或 table_id（链接里已含 table 时可留空）', value: tableId, placeholder: 'tblxxxx', onChange: setTableId }),
            h('div', { className: 'rdw-note' }, `读取身份：${larkCli ? `lark-cli 就绪（${larkCli}）` : 'lark-cli 未找到'}　·　本工作台不保存飞书凭证。`),
          ),
          h(
            'div',
            { className: 'rdw-card', style: { marginTop: 12 } },
            h('h3', null, '3. 字段映射（可选）'),
            h('div', { className: 'rdw-note' }, '选了项目需求源就用它的映射；留空则按「标题 / 状态」自动识别。'),
            h(Field, { label: '标题字段名', value: titleField, placeholder: '自动识别', onChange: setTitleField }),
            h(Field, { label: '状态字段名（回写状态也用它）', value: statusField, placeholder: '自动识别', onChange: setStatusField }),
          ),
          h(
            'div',
            { className: 'rdw-card', style: { marginTop: 12 } },
            h('h3', null, '全局参数请到左侧「⚙️ 设置」模块'),
            h('div', { className: 'rdw-note' }, 'AI 全流程默认、界面显示、WeKnora 知识同步、日志保留天数等全局参数，已统一移到左侧「⚙️ 设置」模块。这里只设置「这个模块自己的工作区目录、需求来源与字段映射」。'),
          ),
          ] : []),
          // ===== 全局设置：只放真正的全局参数（不含项目目录/需求来源/字段映射）=====
          ...(isGlobal ? [
          h(
            'div',
            { className: 'rdw-card' },
            h('h3', null, 'AI 全流程默认'),
            h(
              'label',
              { className: 'rdw-checkrow', style: { marginTop: 4 } },
              h('input', {
                type: 'checkbox',
                checked: flowTeamMode,
                onChange: (event) => setFlowTeamMode(event.target.checked),
              }),
              h('span', null, '新建流水线默认用 AgentTeams 团队执行'),
            ),
            h(
              'div',
              { className: 'rdw-note', style: { marginTop: 4 } },
              '勾上后，新流水线的阶段指令会以 /agent-teams 开头：真的拉团队执行，建团队时要在计划里点一次 Approve 才开始。不勾就是当前会话直接干。这只是新建时的默认值，每条流水线开始前还能单独改。',
            ),
          ),
          // 需求3：界面小节 —— 显示/隐藏「📄 飞书文档」工具模块（默认隐藏）
          h(
            'div',
            { className: 'rdw-card', style: { marginTop: 12 } },
            h('h3', null, '界面'),
            h(
              'label',
              { className: 'rdw-toolbar', style: { cursor: 'pointer' } },
              h('input', {
                type: 'checkbox',
                checked: Boolean(showDocsModule),
                onChange: (event) => { if (typeof onToggleDocsModule === 'function') onToggleDocsModule(event.target.checked) },
              }),
              h('span', null, '显示飞书文档模块'),
            ),
            h('div', { className: 'rdw-note', style: { marginTop: 4 } }, '默认隐藏左侧的「📄 飞书文档」工具模块。需求表模块不受影响；飞书配置与已拉取的文档缓存都会保留。'),
          ),
          // WeKnora 知识同步（全局）：模板/标签编辑 + 从内置默认初始化 + 保存到 view.weknoraSync
          h(
            'div',
            { className: 'rdw-card', style: { marginTop: 12 } },
            h('h3', null, 'WeKnora 知识同步'),
            h(WeknoraSyncSection, {
              value: weknoraSync,
              onSave: onSaveWeknoraSync,
              scopeLabel: '全局',
            }),
          ),
          // 诊断：外部接口调用日志的全局保留天数
          h(
            'div',
            { className: 'rdw-card', style: { marginTop: 12 } },
            h('h3', null, '日志与诊断'),
            h(Field, {
              label: '调用日志保留天数（全局，默认 30）',
              value: logRetentionDays,
              placeholder: '30',
              onChange: setLogRetentionDays,
            }),
            h('div', { className: 'rdw-note' }, '外部接口（WeKnora / 飞书）的调用日志按天分文件存放在工作台数据目录；超过保留天数的会自动清理。可在左侧「🧾 调用日志」模块里查看与导出。'),
          ),
          ] : []),
          h(
            'div',
            { className: 'rdw-toolbar', style: { marginTop: 14 } },
            h(
              'button',
              {
                className: 'rdw-btn primary',
                disabled: busy,
                onClick: async () => {
                  setBusy(true)
                  try {
                    // 模块模式保存「这个模块自己的」项目目录/需求来源/字段映射；全局模式只保存全局参数。
                    const patch = isGlobal
                      ? { flowTeamMode: flowTeamMode ? 'true' : 'false', logRetentionDays: String(logRetentionDays ?? '30') }
                      : { baseInput: link, tableId, projectDir, titleField, statusField, sourceName }
                    await onSave(patch)
                  } finally {
                    setBusy(false)
                  }
                },
              },
              busy ? '保存中…' : (isGlobal ? '保存全局设置' : '保存并拉取需求'),
            ),
          ),
        ),
      )
    }

    /**
     * 全局设置模块（左栏「⚙️ 设置」）：把原来散落在各模块设置里的全局参数集中到一处。
     * 复用 SettingsView 的「全局模式」（moduleKey 为空），自己负责加载需求源与保存。
     */
    function GlobalSettingsModule({ state, view, saveViewPatch, reloadState, reloadTables, reloadView, uiWorkspace, onClose }) {
      const [sources, setSources] = useState(null)
      const [failure, setFailure] = useState('')
      const [toast, setToast] = useState('')
      const loadSources = useCallback(async () => {
        try { setSources(await api('/sources')) } catch { setSources(null) }
      }, [])
      useEffect(() => { void loadSources() }, [loadSources])
      const chooseDirectory = async () => {
        if (!uiWorkspace?.pickDirectory) return
        const picked = await uiWorkspace.pickDirectory()
        if (!picked) return
        try {
          await api('/settings', { method: 'POST', body: JSON.stringify({ projectDir: picked }) })
          notifySettingsChanged({ projectDir: picked })
          await reloadState?.()
          await reloadTables?.()
          await reloadView?.()
          await loadSources()
          setToast('已切换全局项目目录')
        } catch (error) {
          setFailure(String(error?.message ?? error))
        }
      }
      const saveSettings = async (patch) => {
        setFailure('')
        try {
          await api('/settings', { method: 'POST', body: JSON.stringify(patch) })
          notifySettingsChanged(patch)
          await reloadState?.()
          await reloadTables?.()
          await reloadView?.()
          setToast('已保存全局设置')
        } catch (error) {
          setFailure(String(error?.message ?? error))
        }
      }
      return h(
        React.Fragment,
        null,
        toast ? h('div', { className: 'rdw-note', style: { margin: '0 12px 6px' } }, toast) : null,
        failure ? h('div', { className: 'rdw-error', role: 'alert', style: { margin: '0 12px 8px' } }, failure) : null,
        h(SettingsView, {
          settings: state?.settings ?? {},
          sources,
          failure,
          larkCli: state?.larkCli,
          chooseDirectory,
          onReloadSources: loadSources,
          onCancel: onClose,
          onSave: saveSettings,
          moduleKey: '',
          showDocsModule: view?.showDocsModule === true,
          onToggleDocsModule: async (next) => { if (saveViewPatch) await saveViewPatch({ showDocsModule: Boolean(next) }) },
          weknoraSync: view?.weknoraSync,
          onSaveWeknoraSync: async (sync) => { if (saveViewPatch) await saveViewPatch({ weknoraSync: sync }) },
        }),
      )
    }

    /**
     * 更新日志条目里的行内标记（`**粗体**`、`` `代码` ``）渲染成元素。
     * CHANGELOG 是人写的，只有这两种标记，不做完整 markdown。
     */
    function richText(text) {
      const parts = String(text ?? '').split(/(\*\*[^*]+\*\*|`[^`]+`)/u).filter(Boolean)
      return parts.map((part, index) => {
        if (/^\*\*[^*]+\*\*$/u.test(part)) return h('strong', { key: index }, part.slice(2, -2))
        if (/^`[^`]+`$/u.test(part)) return h('code', { key: index }, part.slice(1, -1))
        return part
      })
    }

    /**
     * 模块数据来源：每个模块自己一份飞书表链接。
     *
     * 以前只有一个「表格设置」，改一次链接所有模块都跟着变；现在链接挂在模块上（存 view.json），
     * 改这个模块只影响这个模块。留空即回到「跟着项目配置走」。
     */
    function ModuleSourceDialog({ moduleKey, moduleTitle, data, onClose, onSaved, moduleSync, globalSync, onSaveModuleSync }) {
      const [link, setLink] = useState('')
      const [failure, setFailure] = useState('')
      const [busy, setBusy] = useState(false)
      const [notice, setNotice] = useState('')
      const [test, setTest] = useState(null)
      const [testing, setTesting] = useState(false)
      const [moduleDir, setModuleDir] = useState('')
      const [titleField, setTitleField] = useState('')
      const [rawField, setRawField] = useState('')
      const [optionNames, setOptionNames] = useState([])
      const loaded = data !== null
      useEffect(() => {
        if (!loaded) return
        setLink(String(data?.baseUrl ?? ''))
        setModuleDir(String(data?.ownProjectDir ?? ''))
        setTitleField(String(data?.fields?.title ?? ''))
        setRawField(String(data?.fields?.rawRequirement ?? ''))
        setTest(null)
        setFailure('')
      }, [loaded, data?.baseUrl, data?.moduleKey])
      useEffect(() => {
        if (!moduleKey) return
        let live = true
        api(`/fields?t=${encodeURIComponent(moduleKey)}`)
          .then((result) => { if (live) setOptionNames(Array.isArray(result?.names) ? result.names : []) })
          .catch(() => { if (live) setOptionNames([]) })
        return () => { live = false }
      }, [moduleKey, loaded])
      const save = async (baseUrl) => {
        setBusy(true)
        setFailure('')
        try {
          const fields = {}
          if (titleField.trim()) fields.title = titleField.trim()
          if (rawField.trim()) fields.rawRequirement = rawField.trim()
          await api('/module-source', { method: 'POST', body: JSON.stringify({ moduleKey, baseUrl, projectDir: moduleDir.trim(), fields: Object.keys(fields).length ? fields : null, setProjectDir: true }) })
          setNotice(baseUrl ? '已保存到这个模块' : '已恢复为跟随项目配置')
          if (typeof onSaved === 'function') await onSaved()
          onClose()
        } catch (error) {
          setFailure(error.message)
        } finally {
          setBusy(false)
        }
      }
      const probe = async () => {
        setTesting(true)
        setTest(null)
        try {
          const result = await api(`/records?table=${encodeURIComponent(`module:${moduleKey}`)}&fresh=1`)
          setTest(
            result?.error
              ? { ok: false, text: `${result.error}${result.detail ? `：${String(result.detail).slice(0, 200)}` : ''}` }
              : { ok: true, text: `读到 ${result?.count ?? result?.items?.length ?? 0} 条记录（${result?.table?.tableId ?? ''}）` },
          )
        } catch (error) {
          setTest({ ok: false, text: error.message })
        } finally {
          setTesting(false)
        }
      }
      return h(
        'div',
        { className: 'rdw-mask', role: 'presentation', onClick: onClose },
        h(
          'div',
          {
            className: 'rdw-modal',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': `模块数据来源：${moduleTitle}`,
            style: { width: 'min(560px,94vw)' },
            onClick: (event) => event.stopPropagation(),
          },
          h(
            'div',
            { className: 'rdw-modal-head' },
            h('strong', null, `数据来源 · ${moduleTitle}`),
            h('span', { className: 'rdw-grow' }),
            h('button', { className: 'rdw-btn', onClick: onClose }, '关闭'),
          ),
          !loaded
            ? h('div', { className: 'rdw-note' }, data?.error ? `读取失败：${data.error}` : '读取中…')
            : h(
                'div',
                null,
                h('div', { className: 'rdw-note', style: { marginBottom: 8 } },
                  '这个链接只属于当前模块：别的模块、别的项目都不会跟着变。留空则跟随「项目配置」（sino-skill-config.json）。'),
                h(Field, {
                  label: '这个模块的多维表格链接',
                  value: link,
                  placeholder: 'https://xxx.feishu.cn/base/xxxx?table=tblxxxx',
                  onChange: (value) => {
                    setLink(value)
                    setTest(null)
                  },
                }),
                h(Field, {
                  label: '这个模块的项目目录（留空 = 跟随当前项目）',
                  value: moduleDir,
                  placeholder: data.projectDir || 'D:\\workspace\\your-project',
                  onChange: setModuleDir,
                }),
                h('div', { className: 'rdw-note' },
                  `读取身份：${data.identity || 'bot'}${data.readOnly ? '　·　只读' : ''}　·　同一个工作台里每个模块各存各的链接与目录，互不牵动。`),
                loaded && data?.resolved
                  ? h('div', { className: 'rdw-note' }, `当前实际读取：${data.resolved.tableId}${data.resolved.label ? `（${data.resolved.label}）` : ''}`)
                  : h('div', { className: 'rdw-note' }, '当前跟随项目配置。'),
                h('div', { className: 'rdw-note', style: { marginTop: 10 } },
                  '字段映射（可选）：手填「标题」与「原始需求」的真实列名，模块就按这两列显示。'),
                h(Field, {
                  label: '标题字段（默认按 页面/标题 自动认）',
                  value: titleField,
                  placeholder: '页面',
                  onChange: setTitleField,
                }),
                h(Field, {
                  label: '原始需求字段（详情里展示的那一列）',
                  value: rawField,
                  placeholder: '需求|方案|问题',
                  onChange: setRawField,
                }),
                optionNames.length
                  ? h('div', { className: 'rdw-note' }, `这张表已有的列：${optionNames.slice(0, 24).join('、')}`)
                  : null,
                failure ? h('div', { className: 'rdw-error', role: 'alert', style: { marginTop: 8 } }, failure) : null,
                notice ? h('div', { className: 'rdw-note', style: { marginTop: 8 } }, notice) : null,
                test ? h('div', { className: 'rdw-note', style: { marginTop: 8, color: test.ok ? undefined : 'var(--dsw-alias-label-danger,#ff6b6b)' } }, test.text) : null,
                // WeKnora 知识同步（模块级）：本模块模板/标签 + 从全局初始化 + 保存到 view.modules[].weknoraSync
                h('div', { style: { marginTop: 14, borderTop: '1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09))', paddingTop: 10 } },
                  h('strong', null, 'WeKnora 知识同步'),
                  h(WeknoraSyncSection, {
                    value: moduleSync,
                    globalValue: globalSync,
                    onSave: onSaveModuleSync,
                    scopeLabel: '本模块',
                  }),
                ),
                h(
                  'div',
                  { className: 'rdw-toolbar', style: { marginTop: 12 } },
                  h('button', { className: 'rdw-btn primary', disabled: busy, onClick: () => save(link.trim()) }, busy ? '保存中…' : '保存到这个模块'),
                  h('button', { className: 'rdw-btn', disabled: busy || !link.trim(), onClick: () => save('') }, '改为跟随项目'),
                  h('span', { className: 'rdw-grow' }),
                  h('button', { className: 'rdw-btn', disabled: testing || !link.trim(), onClick: probe }, testing ? '读取中…' : '先试着读一次'),
                ),
              ),
        ),
      )
    }

    /**
     * 模块工作区弹窗：每个模块自己的项目目录。
     * 以前「选工作区」写的是全局 settings.projectDir，所以一改全改；
     * 现在只写这个模块自己的目录，别的模块一点不动。
     */
    function WorkspaceDialog({ moduleKey, moduleTitle, data, onSave, onClose, chooseDirectory }) {
      const [dir, setDir] = useState('')
      const [busy, setBusy] = useState(false)
      const [failure, setFailure] = useState('')
      const [done, setDone] = useState('')
      useEffect(() => {
        if (data === null) return
        setDir(String(data?.ownProjectDir ?? ''))
        setFailure('')
        setDone('')
      }, [data])
      const save = async (projectDir) => {
        setBusy(true)
        setFailure('')
        try {
          await onSave(projectDir)
          setDone(projectDir ? `已把「${moduleTitle}」的工作区设为 ${projectDir}` : '已恢复为跟随当前项目')
        } catch (error) {
          setFailure(error.message)
        } finally {
          setBusy(false)
        }
      }
      const pick = async () => {
        if (typeof chooseDirectory !== 'function') return
        const picked = await chooseDirectory(String(data?.ownProjectDir ?? data?.projectDir ?? ''))
        if (picked) {
          setDir(picked)
          await save(picked)
        }
      }
      return h(
        'div',
        { className: 'rdw-mask', role: 'presentation', onClick: onClose },
        h(
          'div',
          {
            className: 'rdw-modal',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': `模块工作区：${moduleTitle}`,
            style: { width: 'min(560px,94vw)' },
            onClick: (event) => event.stopPropagation(),
          },
          h(
            'div',
            { className: 'rdw-modal-head' },
            h('strong', null, `工作区 · ${moduleTitle}`),
            h('span', { className: 'rdw-grow' }),
            h('button', { className: 'rdw-btn', onClick: onClose }, '关闭'),
          ),
          data === null
            ? h('div', { className: 'rdw-note' }, '读取中…')
            : h(
                'div',
                null,
                h('div', { className: 'rdw-note', style: { marginBottom: 8 } },
                  '这个目录只属于当前模块：技能扫描、开发指令里的工作目录都按它来；别的模块保持各自的选择。'),
                h(Field, {
                  label: '这个模块的项目目录（留空 = 跟随当前项目）',
                  value: dir,
                  placeholder: data?.projectDir || 'D:\\workspace\\your-project',
                  onChange: setDir,
                }),
                h('div', { className: 'rdw-note' },
                  `当前实际生效：${data?.projectDir || '（还没选）'}${data?.ownProjectDir ? '（本模块自己的）' : '（跟随当前项目）'}`
                  + `　·　${data?.hasSource ? `已认到 ${data?.tableCount ?? 0} 张表` : '这个目录里没认到需求表'}`),
                data?.moduleSource?.tableId
                  ? h('div', { className: 'rdw-note' }, `本模块自己的表格链接：${data.moduleSource.tableId}（目录换了也不影响它）`)
                  : null,
                failure ? h('div', { className: 'rdw-error', role: 'alert', style: { marginTop: 8 } }, failure) : null,
                done ? h('div', { className: 'rdw-note', style: { marginTop: 8 } }, done) : null,
                h(
                  'div',
                  { className: 'rdw-toolbar', style: { marginTop: 12 } },
                  h('button', { className: 'rdw-btn primary', disabled: busy, onClick: () => save(dir.trim()) }, busy ? '保存中…' : '只改这个模块'),
                  h('button', { className: 'rdw-btn', disabled: busy, onClick: () => save('') }, '改为跟随当前项目'),
                  h('span', { className: 'rdw-grow' }),
                  h('button', { className: 'rdw-btn', disabled: busy || typeof chooseDirectory !== 'function', onClick: pick }, '用系统目录选择器挑选'),
                ),
              ),
        ),
      )
    }

    /**
     * 更新日志弹窗：左栏底部「vX.Y.Z · 更新日志」点开。
     *
     * 内容来自包内 CHANGELOG.md（走 /changelog 接口解析成 sections），
     * 只读不写；当前版本那一段标「当前版本」并默认展开在顶部。
     */
    function ChangelogDialog({ data, current, onClose }) {
      const sections = data?.sections ?? []
      const loading = data === null
      return h(
        'div',
        { className: 'rdw-mask', role: 'presentation', onClick: onClose },
        h(
          'div',
          {
            className: 'rdw-modal',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': '更新日志',
            style: { width: 'min(620px,94vw)', maxHeight: '80vh' },
            onClick: (event) => event.stopPropagation(),
          },
          h(
            'div',
            { className: 'rdw-modal-head' },
            h('strong', null, '更新日志'),
            h('span', { className: 'rdw-note' }, `当前 v${current}`),
            h('span', { className: 'rdw-grow' }),
            h('button', { className: 'rdw-btn', onClick: onClose }, '关闭'),
          ),
          loading
            ? h('div', { className: 'rdw-note' }, '读取中…')
            : sections.length
              ? h(
                  'div',
                  { className: 'rdw-changelog' },
                  ...sections.map((section) =>
                    h(
                      'div',
                      { key: section.version, className: `rdw-cl-section${section.version === current ? ' is-current' : ''}` },
                      h(
                        'div',
                        { className: 'rdw-cl-head' },
                        h('strong', null, `v${section.version}`),
                        section.version === current ? h('span', { className: 'rdw-cl-tag' }, '当前版本') : null,
                        section.date ? h('span', { className: 'rdw-note' }, section.date) : null,
                      ),
                      h('ul', { className: 'rdw-cl-items' }, ...section.items.map((item, index) => h('li', { key: index }, ...richText(item)))),
                    ),
                  ),
                )
              : h('div', { className: 'rdw-note' }, data?.error ? `读不到更新日志：${data.error}` : '这个包里没有 CHANGELOG.md。'),
        ),
      )
    }

    /**
     * WeKnora 知识同步确认弹窗（生成指令前）。
     *
     * 两个勾选：开工前先检索知识库 / 完成后沉淀回写。勾选状态存 localStorage（按需求 id），
     * 确认时把勾选状态回传给调用方写进 run 记录（run.weknora）。
     * 同时给出模板 / 标签的只读预览（可展开编辑后保存到全局或本模块）。
     *
     * props:
     *  - item, module
     *  - globalSync, moduleSync：三层 resolve 的两层（内置默认在纯函数里兜底）
     *  - initial：{ searchBefore, syncAfter } 初始勾选（来自 localStorage / run 记录）
     *  - onConfirm({ searchBefore, syncAfter })：确认回调
     *  - onCancel()
     *  - onSaveGlobal(sync) / onSaveModule(sync)：保存模板标签（可选，缺省不显示保存按钮）
     */
    /**
     * WeKnora 知识同步配置小节（可复用，嵌在设置页 / 模块设置弹窗里）。
     *
     * props:
     *  - value：当前生效的 { enabled, template, tags[] }（已 resolve 到本层）
     *  - globalValue：全局配置（模块级小节用来「从全局初始化」；全局小节不传）
     *  - onSave(sync)：保存 { enabled, template, tags[] }
     *  - scopeLabel：'全局' | '本模块'
     *  - connection：可选，连接信息只读展示 { baseUrl, knowledgeBaseId, configured }
     *  - sampleItem / sampleModule：预览用样例（缺省用内置样例）
     */
    function WeknoraSyncSection({ value, globalValue, onSave, scopeLabel, connection, sampleItem, sampleModule }) {
      const resolved = resolveWeknoraSync(value, null, DEFAULT_WEKNORA_SYNC)
      const [enabled, setEnabled] = useState(Boolean(resolved.enabled))
      const [tplDraft, setTplDraft] = useState(resolved.template)
      const [tagsDraft, setTagsDraft] = useState((resolved.tags ?? []).join('\n'))
      const [busy, setBusy] = useState(false)
      const previewTags = String(tagsDraft ?? '').split('\n').map((line) => line.trim()).filter(Boolean)
      const previewDoc = buildKnowledgeDoc(sampleItem ?? { title: '示例需求', code: 'PR-1', owner: '张三', project: 'demo', status: '已完成' }, null, tplDraft, previewTags, sampleModule)
      const save = async () => {
        if (busy || typeof onSave !== 'function') return
        setBusy(true)
        try {
          await onSave({ enabled, template: String(tplDraft ?? ''), tags: previewTags })
        } finally {
          setBusy(false)
        }
      }
      return h(
        'div',
        { className: 'rdw-weknora-section', 'aria-label': `WeKnora 知识同步（${scopeLabel}）` },
        h('div', { className: 'rdw-note', style: { marginBottom: 6 } },
          `连接信息（baseUrl / apiKey / 知识库）在项目 sino-skill-config.json 的 weknora 段配置，这里只读展示，不写入 view.json。`),
        connection
          ? h('div', { className: 'rdw-note', style: { marginBottom: 6 } },
            `连接状态：${connection.configured ? '已配置' : '未配置'}${connection.baseUrl ? ` · ${connection.baseUrl}` : ''}${connection.knowledgeBaseId ? ` · 知识库 ${connection.knowledgeBaseId}` : ''}`)
          : null,
        h(
          'label',
          { className: 'rdw-checkrow', style: { display: 'inline-flex', marginBottom: 6 } },
          h('input', { type: 'checkbox', checked: enabled, onChange: (event) => setEnabled(event.target.checked) }),
          h('span', null, `启用 WeKnora 知识同步（${scopeLabel}）`),
        ),
        h(Field, { label: '知识沉淀模板（单花括号占位符，如 {需求标题}）', value: tplDraft, onChange: setTplDraft, textarea: true }),
        h('div', { className: 'rdw-note', style: { marginBottom: 4 } }, `可用占位符：${WEKNORA_PLACEHOLDERS.map((name) => `{${name}}`).join(' ')}`),
        h(Field, { label: '标签（一行一个，key:value 或纯值）', value: tagsDraft, onChange: setTagsDraft, textarea: true }),
        h('div', { className: 'rdw-toolbar', style: { marginTop: 6 } },
          h('button', { className: 'rdw-btn', onClick: () => { setTplDraft(DEFAULT_WEKNORA_TEMPLATE); setTagsDraft(DEFAULT_WEKNORA_TAGS.join('\n')) } }, '从内置默认初始化'),
          typeof globalValue === 'object' && globalValue
            ? h('button', { className: 'rdw-btn', onClick: () => { const g = resolveWeknoraSync(globalValue, null, DEFAULT_WEKNORA_SYNC); setTplDraft(g.template); setTagsDraft((g.tags ?? []).join('\n')) } }, '从全局初始化')
            : null,
          h('span', { className: 'rdw-grow' }),
          h('button', { className: 'rdw-btn primary', disabled: busy, onClick: save }, busy ? '保存中…' : `保存${scopeLabel}配置`),
        ),
        h('div', { className: 'rdw-note', style: { marginTop: 6, marginBottom: 2 } }, '预览（写回 WeKnora 的文档正文）：'),
        h('pre', { className: 'rdw-preview', style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontFamily: 'monospace', fontSize: 12, maxHeight: 220, overflow: 'auto', margin: 0 } }, previewDoc.content),
      )
    }

    function DetailView({ item, settings, toast, instruction, copyInstruction, writeBack, chooseDirectory, onClose, runs, onUpdateRun, expertData, reloadExperts, saveSettings, setToast, service, module, saveModules, allModules, moduleDir, globalView, saveGlobalView }) {
      // hooks 必须在任何 early return 之前（React 规则）：弹窗开关 + 弹窗内的指令草稿 + 发送中状态
      const [taskDialog, setTaskDialog] = useState(null) // { text, busy, level, reason } | null
      const [taskDraft, setTaskDraft] = useState('')
      const [taskBusy, setTaskBusy] = useState(false)
      // 需求1：模板编辑面板（与需求2 共用弹窗）。tplOpen=是否展开模板编辑；tplDraft=模板草稿
      const [tplOpen, setTplOpen] = useState(false)
      const [tplDraft, setTplDraft] = useState('')
      const [tplBusy, setTplBusy] = useState(false)
      // 模板 textarea 的光标位置：插入变量/字段时插到光标处，而不是永远追加到末尾。
      const tplTextareaRef = useRef(null)
      const tplCursorRef = useRef(0)
      const insertAtCursor = (text) => {
        const ta = tplTextareaRef.current
        // 记录插入前的滚动位置，插入后恢复，避免页面/文本域跳到最下面。
        const prevScrollTop = ta ? ta.scrollTop : 0
        setTplDraft((prev) => {
          const cur = String(prev ?? '')
          // 优先用 textarea 实时光标；拿不到就退回上次记录的位置；再退回末尾。
          const start = ta && typeof ta.selectionStart === 'number' ? ta.selectionStart : tplCursorRef.current
          const end = ta && typeof ta.selectionEnd === 'number' ? ta.selectionEnd : start
          const s = Math.max(0, Math.min(start, cur.length))
          const e = Math.max(s, Math.min(end, cur.length))
          const next = cur.slice(0, s) + text + cur.slice(e)
          const caret = s + text.length
          tplCursorRef.current = caret
          // 渲染后把光标移到插入内容之后，但不改变滚动位置（preventScroll + 恢复 scrollTop）。
          if (typeof setTimeout === 'function') setTimeout(() => {
            const el = tplTextareaRef.current
            if (!el) return
            try {
              el.focus({ preventScroll: true })
              el.setSelectionRange(caret, caret)
              el.scrollTop = prevScrollTop
            } catch { /* ignore */ }
          }, 0)
          return next
        })
      }
      // WeKnora 知识同步：完成后回写的预览弹窗开关（勾选在 taskDialog 内）
      const [syncPreview, setSyncPreview] = useState(null) // { runId, doc } | null
      const [syncBusy, setSyncBusy] = useState(false)
      // 指令内容编辑弹窗（放在所有既有 useState 之后，避免打乱既有 state 索引）
      const [taskEditorOpen, setTaskEditorOpen] = useState(false)
      if (!item) {
        return h('div', { className: 'rdw-empty' }, '选一条需求，这里会显示详情和「交给 AI 开发」的入口')
      }
      const statuses = ['待开发', '开发中', '已完成']
      const expertOptions = [
        ...(expertData?.experts ?? []).map((expert) => ({ value: `agent:${expert.agentId}`, label: `专家 · ${expertLabel(expert)}` })),
        ...(expertData?.teams ?? []).map((team) => ({ value: `team:${team.id}`, label: `专家团 · ${team.name}（${team.members.length} 人）` })),
      ]
      const expertPick = resolveExpertPick(settings, expertData)
      // 选过的专家可能已被删掉（或换了 id）：这时下拉要落回「不用专家」，
      // 否则 select 会显示成空/第一项，「再选一次不用专家」也不会触发 change。
      const expertValue = expertOptions.some((option) => option.value === String(settings?.expert ?? '')) ? String(settings?.expert ?? '') : ''
      const mappedBlocks = [
        ['需求编号', item.code],
        ['原始需求', item.rawRequirement],
        ['详细设计', item.design],
        ['详细设计链接', item.designLink],
        ['开发补充描述', item.devSupplement],
        ['验收标准', item.acceptance],
        ['优先级', item.priority],
      ].filter((pair) => pair[1])

      // 目标工作区目录：由 TableModule 传入的 moduleDir（模块自己的 projectDir 优先，没填才跟随全局）。
      // 以前这里只读全局 settings.projectDir，导致「改一个模块的目录，所有模块的指令一起变」，
      // 且与 📁 按钮/执行记录用的目录不一致。现在统一用同一个 moduleDirNow。
      const moduleDirNow = String(moduleDir ?? settings?.projectDir ?? '').trim()
      // 需求1：当前模块的指令模板（空 = 用默认指令）
      const currentTemplate = typeof module?.instructionTemplate === 'string' ? module.instructionTemplate : ''
      // 读某条需求上次的勾选状态（localStorage，按需求 id 存；读不到返回 undefined 走默认）
      const readWeknoraPrefs = () => {
        try {
          if (typeof localStorage === 'undefined') return undefined
          const raw = localStorage.getItem(`rdw:weknora:${item.id}`)
          return raw ? JSON.parse(raw) : undefined
        } catch {
          return undefined
        }
      }
      // 写勾选状态（localStorage；失败不影响主流程）
      const writeWeknoraPrefs = (prefs) => {
        try {
          if (typeof localStorage === 'undefined') return
          localStorage.setItem(`rdw:weknora:${item.id}`, JSON.stringify(prefs))
        } catch {
          /* 忽略 */
        }
      }
      // D-79：本需求「待沉淀」标记（勾了「完成后回写」→ 开工成功时置位；run 设 done 时消费；沉淀成功清除）
      const syncFlagKey = () => `rdw:weknora:pending:${item.id}`
      const markSyncPending = () => {
        try {
          if (typeof localStorage === 'undefined') return
          localStorage.setItem(syncFlagKey(), '1')
        } catch {
          /* 忽略 */
        }
      }
      const hasSyncPending = () => {
        try {
          if (typeof localStorage === 'undefined') return false
          return localStorage.getItem(syncFlagKey()) === '1'
        } catch {
          return false
        }
      }
      const clearSyncFlag = () => {
        try {
          if (typeof localStorage === 'undefined') return
          localStorage.removeItem(syncFlagKey())
        } catch {
          /* 忽略 */
        }
      }
      // 开工前检索知识库：POST /weknora/search，命中拼进 taskDraft 的「参考知识」段（超时/失败降级不阻塞开工）
      const runWeknoraSearch = async () => {
        const query = [item.title, item.rawRequirement].filter(Boolean).join(' ').slice(0, 200)
        try {
          const result = await api('/weknora/search', {
            method: 'POST',
            body: JSON.stringify({ projectDir: moduleDirNow, moduleKey: module?.key ?? '', query }),
          })
          // D-77：后端 403/404 也返回 HTTP200+{ok:false}，不能吞成「没检索到」——先把错误透出
          if (result?.ok === false) {
            setToast && setToast(`知识库检索失败（不影响开工）：${result.error ?? '未知原因'}`)
            return
          }
          // D-77：后端成功返回 {ok:true, results:[...]}，读 results（不是 items）
          const hits = Array.isArray(result?.results) ? result.results : []
          if (!hits.length) {
            setToast && setToast('知识库没检索到相关历史经验，继续开工')
            return
          }
          // 真实 WeKnora 命中字段是 knowledge_title / knowledge_description / matched_content / score，
          // 不是 title/snippet；且同一篇文档会返回多个 chunk —— 统一交给纯函数去重/取名/取摘要。
          const lines = buildKnowledgeSearchLines(hits, 5)
          if (!lines.length) {
            setToast && setToast('知识库没检索到相关历史经验，继续开工')
            return
          }
          const block = `\n\n## 参考知识（来自 WeKnora，开工前检索）\n${lines.join('\n')}`
          // 幂等：先剥掉上一次的「参考知识」段再追加，避免重复勾选/反复检索叠加多段。
          const MARK = '\n\n## 参考知识（来自 WeKnora，开工前检索）\n'
          setTaskDraft((prev) => {
            let base = String(prev ?? '')
            const idx = base.indexOf(MARK)
            if (idx >= 0) {
              const next = base.indexOf('\n\n## ', idx + MARK.length)
              base = next >= 0 ? base.slice(0, idx) + base.slice(next) : base.slice(0, idx)
            }
            return `${base}${block}`
          })
          setToast && setToast(`已检索到 ${lines.length} 条相关历史经验，已拼进指令`)
        } catch (error) {
          setToast && setToast(`知识库检索失败（不影响开工）：${error?.message ?? error}`)
        }
      }
      // 打开弹窗：预填指令；勾选状态从 localStorage 读回（按需求 id）。
      // 若上次勾了「开工前检索」，打开时自动检索并把命中拼进指令。
      const openTaskDialog = () => {
        const prefs = readWeknoraPrefs() ?? {}
        const effectiveSettings = { ...(settings ?? {}), projectDir: moduleDirNow }
        const text = renderInstructionTemplate(item, effectiveSettings, [], resolveExpertPick(effectiveSettings, expertData), currentTemplate)
        setTaskDraft(text)
        setTaskDialog({ text, level: null, reason: '', searchBefore: Boolean(prefs.searchBefore), syncAfter: prefs.syncAfter === undefined ? true : Boolean(prefs.syncAfter) })
        if (prefs.searchBefore) runWeknoraSearch()
      }
      // 切换勾选：更新弹窗内状态 + 立即写 localStorage（记住选择）
      const toggleWeknoraPref = (key, value) => {
        setTaskDialog((prev) => (prev ? { ...prev, [key]: value } : prev))
        const prefs = { ...(readWeknoraPrefs() ?? {}), [key]: value }
        writeWeknoraPrefs(prefs)
        // 勾上「开工前先检索知识库」时立即检索并拼段（以前只能再手动点「重新检索知识库」，勾了却没反应）
        if (key === 'searchBefore' && value === true) runWeknoraSearch()
      }
      // 完成后回写入口：从最新 run 记录生成预览 → 确认后调 POST /weknora/sync
      const openSyncPreview = async () => {
        const mine = (runs ?? []).filter((run) => run && ((run.recordId && run.recordId === item.id) || (!run.recordId && run.title === item.title)))
        const latest = mine.length ? [...mine].sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')))[0] : null
        const resolved = resolveWeknoraSync(module?.weknoraSync, globalView?.weknoraSync, DEFAULT_WEKNORA_SYNC)
        // 需求：同步文档不再带任何标签（业务线/产品/技能/类型/方案/其他全部取消）。
        // 传空标签数组 → buildKnowledgeDoc 不拼标签前缀、正文也不追加 tags 行，标题为纯需求标题。
        const doc = buildKnowledgeDoc(item, latest, resolved.template, [], module)
        // 先展示预览（用当前模板渲染的文档），随后拉 openspec 变更列表。
        setSyncPreview({
          runId: latest?.id ?? '',
          doc,
          tags: [],
          // 文档标题可在预览页编辑：初始为纯需求标题（无标签前缀）。
          title: buildSyncTitle([], item),
          changes: [],
          activeChanges: [],
          archivedChanges: [],
          changeQuery: '',
          changeName: '',
          buildingDoc: false,
          docError: '',
          docMode: 'preview',
        })
        // 拉 openspec 变更列表（未归档在前、已归档在后，各自按更新日期降序）。
        api('/weknora/changes', {
          method: 'POST',
          body: JSON.stringify({ projectDir: moduleDirNow }),
        }).then((listing) => {
          let active = Array.isArray(listing?.active) ? listing.active : []
          let archived = Array.isArray(listing?.archived) ? listing.archived : []
          const items = Array.isArray(listing?.items) ? listing.items : [...active, ...archived]
          // 容错：后端旧版本只返回 items（无 active/archived 分组）时，把 items 当作未归档兜底显示。
          if (!active.length && !archived.length && items.length) active = items
          setSyncPreview((prev) => (prev ? { ...prev, changes: items, activeChanges: active, archivedChanges: archived } : prev))
        }).catch(() => {})
      }
      // 根据选中的 openspec 变更重新生成沉淀文档（LLM 汇总需求 + 过程文档）。
      const regenerateSyncDoc = async (changeName) => {
        if (!syncPreview) return
        const chosen = String(changeName ?? syncPreview.changeName ?? '').trim()
        setSyncPreview((prev) => (prev ? { ...prev, changeName: chosen, buildingDoc: true, docError: '' } : prev))
        try {
          const requirement = {
            title: item?.title ?? '',
            code: item?.code ?? '',
            owner: item?.owner ?? '',
            project: item?.project ?? '',
            type: item?.type ?? '',
            priority: item?.priority ?? '',
            rawRequirement: item?.rawRequirement ?? '',
          }
          const result = await api('/weknora/build-doc', {
            method: 'POST',
            body: JSON.stringify({ projectDir: moduleDirNow, changeName: chosen, requirement }),
          })
          if (result?.ok && result.content) {
            setSyncPreview((prev) => (prev ? { ...prev, doc: { ...prev.doc, content: result.content }, buildingDoc: false, docError: '' } : prev))
          } else {
            setSyncPreview((prev) => (prev ? { ...prev, buildingDoc: false, docError: result?.error ?? '文档生成失败，可手动编辑' } : prev))
          }
        } catch (error) {
          setSyncPreview((prev) => (prev ? { ...prev, buildingDoc: false, docError: `文档生成失败：${error?.message ?? error}` } : prev))
        }
      }
      // 确认沉淀：POST /weknora/sync（后端代理 knowledge-bases/:id/knowledge/manual）
      const confirmSync = async () => {
        if (syncBusy || !syncPreview) return
        setSyncBusy(true)
        try {
          const doc = syncPreview.doc
          // 需求：同步文档不再带任何标签。标题用预览页里用户编辑后的标题（syncPreview.title），
          // 没编辑过就退回纯需求标题（无标签前缀）。
          const finalTitle = String(syncPreview.title ?? '').trim() || buildSyncTitle([], item)
          const result = await api('/weknora/sync', {
            method: 'POST',
            body: JSON.stringify({
              projectDir: moduleDirNow,
              moduleKey: module?.key ?? '',
              recordId: item.id,
              title: finalTitle,
              content: doc.content,
              tags: [],
            }),
          })
          // D-78：后端失败也返回 HTTP200+{ok:false}，api() 不抛错——必须显式判 ok，否则假成功
          if (result?.ok === false) throw new Error(result.error || '沉淀失败')
          setToast && setToast('已沉淀到 WeKnora 知识库')
          setSyncPreview(null)
          // D-79：沉淀成功后清除「本需求待沉淀」标记，避免重复提示
          clearSyncFlag()
        } catch (error) {
          setToast && setToast(`沉淀失败：${error?.message ?? error}`)
        } finally {
          setSyncBusy(false)
        }
      }
      // 确认开工：三级降级发送；成功后把这条需求记成「开发中」
      const confirmStartTask = async () => {
        if (taskBusy) return
        const text = String(taskDraft ?? '').trim()
        if (!text) {
          setToast('指令是空的，先写点内容再开工')
          return
        }
        setTaskBusy(true)
        try {
          // 当前会话 id 由「＋ 专家」入口上报到服务端（/composer/session），这里读回来做二级降级
          const session = await api('/composer/session').catch(() => ({}))
          // 业务逻辑全在纯函数里（可测）：三级降级 + 写 runs + 回写飞书
          const result = await runConfirmTask({
            service,
            text,
            dir: moduleDirNow,
            currentSessionId: session?.sessionId,
            onUpdateRun,
            writeBack,
            itemId: item.id,
            title: item.title,
          })
          if (result.ok) {
            const levelText = result.level === 'new-session'
              ? '已在新会话里开始'
              : result.level === 'current-session'
                ? '已发到当前对话'
                : '已复制到剪贴板（宿主没给出可用的对话能力）'
            setToast(`「${item.title}」${levelText}`)
            // D-79：开工成功且勾了「完成后回写」→ 置「待沉淀」标记，run 设为 done 时自动弹沉淀预览
            if (taskDialog?.syncAfter) markSyncPending()
            setTaskDialog(null)
          } else {
            setTaskDialog({ text, level: 'none', reason: result.reason ?? '' })
            setToast(`没能发出去：${result.reason ?? '未知原因'}（指令已保留在弹窗里）`)
          }
        } finally {
          setTaskBusy(false)
        }
      }
      // 给 handler 贴只读标记：测试靠它断言「按钮接的是哪个 handler」。
      // 用标记而非引用比较——每次渲染都是新闭包，引用恒不等，比不了。
      // 标记不参与任何业务判断，生产路径不受影响。
      confirmStartTask.__handlerKind = 'confirm'

      // 问题 B（方案2）：旧宿主没有 sessions 时，主按钮只做「复制指令」，不建会话、不写 runs、不回写飞书。
      // 文案与行为必须一致——不能文案说复制、实际却把任务标成开工。
      const copyOnly = async () => {
        const text = String(taskDraft ?? '').trim()
        if (!text) {
          setToast('指令是空的')
          return
        }
        try {
          await navigator.clipboard.writeText(text)
          setToast('已复制指令（当前宿主不支持自动建会话）')
        } catch {
          setToast('剪贴板不可用，复制失败')
        }
      }
      copyOnly.__handlerKind = 'copy'

      // 需求1：打开模板编辑（预填当前模板草稿）
      const openTemplateEditor = () => {
        setTplDraft(currentTemplate)
        setTplOpen(true)
      }
      // 实时预览：用当前草稿渲染（空草稿 → 默认指令）。projectDir 用本模块的工作目录。
      const tplPreview = () => renderInstructionTemplate(item, { ...(settings ?? {}), projectDir: moduleDirNow }, [], resolveExpertPick(settings ?? {}, expertData), tplDraft)
      // 「插入默认指令正文」：把 buildInstruction 当前输出**去掉前缀**塞进模板，作为起点。
      // 模板只放正文，/agent-teams 由系统统一加（方案A）；不剥的话会双前缀（D-74）。
      // 逻辑在纯函数 buildTemplateDraft 里（可直测），这里只负责塞进草稿。
      const insertDefaultBody = () => {
        setTplDraft(buildTemplateDraft(item, { ...(settings ?? {}), projectDir: moduleDirNow }, [], resolveExpertPick(settings ?? {}, expertData)))
      }
      // 保存模板：写 view.modules[].instructionTemplate（清空 = 回到默认）
      const saveTemplate = async () => {
        if (tplBusy) return
        if (!module?.key || typeof saveModules !== 'function') {
          setToast('这个模块不支持保存模板')
          return
        }
        setTplBusy(true)
        try {
          const trimmed = String(tplDraft ?? '').trim()
          const tooLong = trimmed.length > 8000
          const value = trimmed.slice(0, 8000)
          // 用全量 modules 重写：找到当前模块，替换 instructionTemplate（空则删字段 = 回到默认）
          // 逻辑在纯函数 computeNextModules 里（可直测）；allModules 由上层 BusinessPanel 的全量 view 传下来
          const next = computeNextModules(allModules, module.key, value)
          const saved = await saveModules({ modules: next })
          if (saved) {
            setToast(tooLong ? `模板已保存（超过 8000 字，已截断到 8000）` : '模板已保存')
            setTplOpen(false)
          } else {
            setToast('模板保存失败，请重试')
          }
        } catch (error) {
          setToast(`模板保存失败：${error?.message ?? error}`)
        } finally {
          setTplBusy(false)
        }
      }

      return h(
        'div',
        { className: 'rdw-detail' },
        h(
          'div',
          { className: 'rdw-toolbar' },
          h('h3', { style: { margin: 0, fontSize: 13.5 } }, item.title),
          h('span', { className: 'rdw-grow' }),
          onClose ? h('button', { className: 'rdw-btn', onClick: onClose }, '关闭详情') : null,
        ),
        h(
          'div',
          { className: 'rdw-meta', style: { marginBottom: 10 } },
          item.status ? h(Chip, { tone: statusTone(item.status) }, item.status) : null,
          item.project ? h(Chip, null, item.project) : null,
          item.owner ? h(Chip, null, `@${item.owner}`) : null,
        ),
        ...mappedBlocks.map(([label, value]) =>
          h(
            'div',
            { key: label, className: 'rdw-card', style: { marginBottom: 8 } },
            h('h3', null, label),
            h('div', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, String(value)),
          ),
        ),
        h('div', { className: 'rdw-note', style: { margin: '12px 0 4px' } }, '表格里的全部字段'),
        h(
          'dl',
          { className: 'rdw-kv' },
          ...Object.entries(item.fields ?? {}).filter(([key]) => !isInternalKey(key)).flatMap(([key, value]) => [h('dt', { key: `k-${key}` }, key), h('dd', { key: `v-${key}` }, formatCellValue(value) || '—')]),
        ),
        h('div', { style: { marginTop: 14 } }, h('div', { className: 'rdw-note' }, `项目目录：${settings.projectDir || '未选择'}`), h('div', { className: 'rdw-toolbar', style: { marginTop: 6 } }, h('button', { className: 'rdw-btn', onClick: chooseDirectory }, '选择项目目录'))),
        h(
          'div',
          { style: { marginTop: 14 } },
          h('button', { className: 'rdw-btn primary', onClick: openTaskDialog }, '生成开发指令…'),
          // 需求1：编辑本模块的指令模板（与生成弹窗共用同一个弹窗）
          h('button', { className: 'rdw-btn', style: { marginLeft: 8 }, onClick: openTemplateEditor }, '编辑指令模板'),
          // 沉淀到 WeKnora：不依赖执行记录，随时可从项目 openspec 变更里选一个沉淀
          h('button', { className: 'rdw-btn', style: { marginLeft: 8 }, onClick: openSyncPreview }, '沉淀到 WeKnora'),
          instruction ? h(Field, { label: '把下面这段发给左侧 AI（可先按需修改）', value: instruction, onChange: () => {}, textarea: true }) : null,
        ),
        // 生成指令弹窗：指令可编辑 + 三个出口（复制 / 发到当前对话 / 确认开工）
        taskDialog
          ? h(
              'div',
              { className: 'rdw-card', style: { marginTop: 14 }, 'aria-label': '生成开发指令弹窗' },
              h(
                'div',
                { className: 'rdw-toolbar' },
                h('strong', null, `生成开发指令 · ${item.title}`),
                h('span', { className: 'rdw-grow' }),
                h('button', { className: 'rdw-btn', onClick: () => setTaskDialog(null) }, '收起'),
              ),
              h('div', { className: 'rdw-note', style: { marginTop: 6 } }, `目标工作区：${moduleDirNow || '（还没选项目目录，将发到当前对话）'}`),
              // WeKnora 知识同步：两个勾选（开工前检索 / 完成后回写），状态按需求 id 存 localStorage
              h(
                'div',
                { className: 'rdw-weknora-checks', style: { marginTop: 8 } },
                h(
                  'label',
                  { className: 'rdw-checkrow', style: { display: 'inline-flex', marginRight: 12 } },
                  h('input', { type: 'checkbox', checked: Boolean(taskDialog.searchBefore), onChange: (event) => toggleWeknoraPref('searchBefore', event.target.checked) }),
                  h('span', null, '开工前先检索知识库'),
                ),
                h(
                  'label',
                  { className: 'rdw-checkrow', style: { display: 'inline-flex' } },
                  h('input', { type: 'checkbox', checked: taskDialog.syncAfter === undefined ? true : Boolean(taskDialog.syncAfter), onChange: (event) => toggleWeknoraPref('syncAfter', event.target.checked) }),
                  h('span', null, '完成后沉淀回写'),
                ),
                taskDialog.searchBefore
                  ? h('button', { className: 'rdw-btn', style: { marginLeft: 8 }, onClick: runWeknoraSearch }, '重新检索知识库')
                  : null,
              ),
              // 指令内容：默认只读预览（限制高度），点「编辑」打开大弹窗查看/修改完整指令
              h('div', { className: 'rdw-note', style: { marginBottom: 4 } }, '指令内容（可先按需修改，确认后按下面按钮发出去）'),
              h('div', { style: { position: 'relative' } },
                h('pre', {
                  className: 'rdw-preview',
                  style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontFamily: 'monospace', fontSize: 12, maxHeight: 160, overflow: 'auto', margin: 0, padding: 8, border: '1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09))', borderRadius: 8, background: 'var(--dsw-alias-bg-base,#16181d)' },
                  onClick: () => setTaskEditorOpen(true),
                  title: '点击编辑完整指令',
                }, taskDraft || '（暂无指令内容）'),
                h('div', { className: 'rdw-toolbar', style: { marginTop: 6 } },
                  h('button', { className: 'rdw-btn', onClick: () => setTaskEditorOpen(true) }, '编辑完整指令…'),
                  h('span', { className: 'rdw-note' }, `${String(taskDraft ?? '').length} 字`),
                ),
              ),
              taskDialog.level === 'none' && taskDialog.reason
                ? h('div', { className: 'rdw-error', style: { marginTop: 8 } }, `上次发送失败：${taskDialog.reason}`)
                : null,
              h(
                'div',
                { className: 'rdw-toolbar', style: { marginTop: 10 } },
                h(
                  'button',
                  {
                    className: 'rdw-btn',
                    onClick: async () => {
                      try {
                        await navigator.clipboard.writeText(taskDraft)
                        setToast('指令已复制到剪贴板')
                      } catch {
                        setToast('剪贴板不可用，复制失败')
                      }
                    },
                  },
                  '复制',
                ),
                h(
                  'button',
                  {
                    className: 'rdw-btn',
                    onClick: async () => {
                      const session = await api('/composer/session').catch(() => ({}))
                      const sent = await promptCurrentSession(service?.sessions, session?.sessionId, taskDraft)
                      setToast(sent.ok ? '已发到当前对话' : `发到当前对话失败：${sent.reason ?? '未知原因'}`)
                    },
                  },
                  '发到当前对话',
                ),
                h('span', { className: 'rdw-grow' }),
                // T2-05：没有工作区目录时不能「确认」——建会话必须知道 cwd，否则只能走降级，不如让用户先选目录
                !moduleDirNow
                  ? h('span', { className: 'rdw-note', style: { marginRight: 8 } }, '先给这个模块选工作区目录')
                  : null,
                h(
                  'button',
                  {
                    className: 'rdw-btn primary',
                    // T2-05 无目录禁用。
                    // 问题 B（方案2）：旧宿主没有 sessions 时，这个按钮**只做复制**——
                    // 文案说「复制指令」，onClick 就必须是 copyOnly（不建会话、不写 runs、不回写飞书）。
                    // 只改文案不改 onClick 是最容易犯的「假修」。
                    disabled: taskBusy || !moduleDirNow,
                    onClick: service?.sessions ? confirmStartTask : copyOnly,
                  },
                  taskBusy
                    ? '发送中…'
                    : !moduleDirNow
                      ? '确认，开始任务'
                      : !service?.sessions
                        ? '复制指令'
                        : '确认，开始任务',
                ),
              ),
            )
          : null,
        // 指令内容编辑弹窗：大区域查看/修改完整指令（展示区太小，点「编辑完整指令」打开）
        taskEditorOpen
          ? h(
              'div',
              { className: 'rdw-mask', role: 'presentation', onClick: () => setTaskEditorOpen(false) },
              h(
                'div',
                { className: 'rdw-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '编辑指令内容弹窗', style: { width: 'min(900px,96vw)', maxWidth: '96vw' }, onClick: (event) => event.stopPropagation() },
                h('div', { className: 'rdw-modal-head' },
                  h('strong', null, '编辑指令内容'),
                  h('span', { className: 'rdw-grow' }),
                  h('button', { className: 'rdw-btn', onClick: () => setTaskEditorOpen(false) }, '关闭'),
                  h('button', { className: 'rdw-btn', title: '关闭', 'aria-label': '关闭', style: { marginLeft: 6, fontSize: 16, lineHeight: 1, padding: '2px 8px' }, onClick: () => setTaskEditorOpen(false) }, '×'),
                ),
                h('div', { className: 'rdw-note', style: { marginBottom: 6 } }, '下面是完整开发指令，可直接修改；关闭后回到原处，「确认，开始任务」会发送修改后的内容。'),
                h('textarea', {
                  className: 'rdw-input',
                  style: { width: '100%', minHeight: 420, maxHeight: '68vh', boxSizing: 'border-box', fontFamily: 'monospace', fontSize: 12, whiteSpace: 'pre-wrap', overflow: 'auto', resize: 'vertical' },
                  value: taskDraft,
                  onChange: (event) => setTaskDraft(event.target.value),
                }),
                h('div', { className: 'rdw-toolbar', style: { marginTop: 8 } },
                  h('button', { className: 'rdw-btn', onClick: async () => { try { await navigator.clipboard.writeText(taskDraft); setToast('指令已复制到剪贴板') } catch { setToast('剪贴板不可用，复制失败') } } }, '复制'),
                  h('span', { className: 'rdw-grow' }),
                  h('span', { className: 'rdw-note' }, `${String(taskDraft ?? '').length} 字`),
                  h('button', { className: 'rdw-btn primary', onClick: () => setTaskEditorOpen(false) }, '完成'),
                ),
              ),
            )
          : null,
        // 需求1：模块级指令模板编辑器（弹窗：左模板 / 中变量说明+字段勾选 / 右实时预览）
        tplOpen
          ? h(
              'div',
              { className: 'rdw-mask', role: 'presentation', onClick: () => setTplOpen(false) },
              h(
                'div',
                { className: 'rdw-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '编辑指令模板弹窗', style: { width: 'min(1180px,96vw)', maxWidth: '96vw' }, onClick: (event) => event.stopPropagation() },
                h('div', { className: 'rdw-modal-head' },
                  h('strong', null, `编辑指令模板 · ${module?.title || item.title || ''}`),
                  h('span', { className: 'rdw-grow' }),
                  h('button', { className: 'rdw-btn', onClick: () => setTplOpen(false) }, '取消'),
                  h('button', { className: 'rdw-btn', title: '关闭', 'aria-label': '关闭', style: { marginLeft: 6, fontSize: 16, lineHeight: 1, padding: '2px 8px' }, onClick: () => setTplOpen(false) }, '×'),
                ),
                h('div', { className: 'rdw-note', style: { marginBottom: 6 } }, '留空 = 使用默认指令（与现在逐字节一致）。变量用 {{变量名}}，点下方变量或勾选字段即可插入。'),
                h('div', { style: { display: 'flex', gap: 12, alignItems: 'stretch', minHeight: 440 } },
                  // 左：模板 textarea
                  h('div', { style: { flex: '1 1 360px', minWidth: 300, display: 'flex', flexDirection: 'column' } },
                    h('div', { className: 'rdw-note', style: { marginBottom: 4 } }, '模板正文（支持 {{变量}}）'),
                    h('textarea', {
                      className: 'rdw-input',
                      ref: tplTextareaRef,
                      style: { flex: 1, minHeight: 360, maxHeight: '62vh', boxSizing: 'border-box', fontFamily: 'monospace', fontSize: 12, whiteSpace: 'pre-wrap', overflow: 'auto', resize: 'vertical' },
                      value: tplDraft,
                      onChange: (event) => { setTplDraft(event.target.value); tplCursorRef.current = event.target.selectionStart ?? 0 },
                      onSelect: (event) => { tplCursorRef.current = event.target.selectionStart ?? 0 },
                      onKeyUp: (event) => { tplCursorRef.current = event.target.selectionStart ?? 0 },
                      onClick: (event) => { tplCursorRef.current = event.target.selectionStart ?? 0 },
                    }),
                    h('div', { className: 'rdw-toolbar', style: { marginTop: 6 } },
                      h('button', { className: 'rdw-btn', onClick: insertDefaultBody }, '插入默认指令正文'),
                      h('button', { className: 'rdw-btn', onClick: () => setTplDraft('') }, '清空（回到默认）'),
                    ),
                    h('div', { className: 'rdw-note', style: { marginTop: 4 } }, '只插入正文；/agent-teams 由系统自动加在最前面'),
                  ),
                  // 中：变量说明 + 多维表格字段勾选
                  h('div', { style: { flex: '0 0 300px', display: 'flex', flexDirection: 'column', gap: 6, maxHeight: '62vh', overflow: 'auto' } },
                    h('div', { className: 'rdw-note', style: { fontWeight: 600 } }, '内置变量（点一下插入，附含义）'),
                    h('div', { style: { display: 'flex', flexDirection: 'column', gap: 3 } },
                      ...INSTRUCTION_VARS.map((v) => h('button', {
                        key: v.key,
                        type: 'button',
                        className: 'rdw-btn',
                        title: v.desc,
                        style: { textAlign: 'left', fontSize: 12, padding: '3px 8px', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', lineHeight: 1.35 },
                        onClick: () => insertAtCursor(`{{${v.key}}}`),
                      },
                        h('span', null, `{{${v.key}}}  ·  ${v.label}`),
                        h('span', { className: 'rdw-note', style: { fontSize: 11 } }, v.desc),
                      )),
                    ),
                    h('div', { className: 'rdw-note', style: { fontWeight: 600, marginTop: 6 } }, '多维表格字段（勾选插入到「需求信息」）'),
                    (() => {
                      const fieldNames = Object.keys(item.fields ?? {}).filter((k) => !isInternalKey(k))
                      if (!fieldNames.length) return h('div', { className: 'rdw-note' }, '（这条需求没有可用的表格字段）')
                      // 已插入的字段（模板里含 {{fields.字段名}}）
                      const inserted = new Set()
                      const re = /\{\{fields\.([^}]+)\}\}/g
                      let m
                      while ((m = re.exec(String(tplDraft ?? '')))) inserted.add(m[1])
                      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 2 } },
                        ...fieldNames.map((name) => {
                          const on = inserted.has(name)
                          return h('label', { key: `fld-${name}`, style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer', padding: '2px 4px' } },
                            h('input', {
                              type: 'checkbox',
                              checked: on,
                              onChange: (event) => {
                                const token = `{{fields.${name}}}`
                                if (event.target.checked) {
                                  // 插入为「- 字段名：值」一行到光标处，方便直接进「需求信息」
                                  const ta = tplTextareaRef.current
                                  const cur = String(tplDraft ?? '')
                                  const pos = ta && typeof ta.selectionStart === 'number' ? ta.selectionStart : tplCursorRef.current
                                  const atLineStart = pos === 0 || cur[pos - 1] === '\n'
                                  insertAtCursor(`${atLineStart ? '' : '\n'}- ${name}：${token}\n`)
                                } else {
                                  setTplDraft((prev) => String(prev ?? '').split('\n').filter((ln) => !ln.includes(token)).join('\n'))
                                }
                              },
                            }),
                            h('span', null, name),
                          )
                        }),
                      )
                    })(),
                  ),
                  // 右：实时预览
                  h('div', { style: { flex: '1 1 360px', minWidth: 300, display: 'flex', flexDirection: 'column' } },
                    h('div', { className: 'rdw-note', style: { marginBottom: 4 } }, '实时预览'),
                    h('pre', { className: 'rdw-preview', style: { flex: 1, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontFamily: 'monospace', fontSize: 12, maxHeight: '62vh', overflow: 'auto', margin: 0, padding: 8, border: '1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09))', borderRadius: 8 } }, tplPreview()),
                    /\{\{\s*defaultBody\s*\}\}/.test(tplDraft) && /\{\{(?!\s*defaultBody\s*\}\})[\w.]+\}\}/.test(tplDraft)
                      ? h('div', { className: 'rdw-note', style: { marginTop: 4 } }, '提示：模板同时含 {{defaultBody}} 和字段占位符，预览里可能出现重复内容（这是你的选择，不会自动去重）。')
                      : null,
                    /^\s*\/agent-teams/i.test(tplDraft)
                      ? h('div', { className: 'rdw-note', style: { marginTop: 4 } }, '模板开头的 /agent-teams 会被系统自动去掉（前缀统一由系统加）')
                      : null,
                  ),
                ),
                h('div', { className: 'rdw-toolbar', style: { marginTop: 10 } },
                  h('span', { className: 'rdw-grow' }),
                  h('button', { className: 'rdw-btn primary', disabled: tplBusy, onClick: saveTemplate }, tplBusy ? '保存中…' : '保存模板'),
                ),
              ),
            )
          : null,
        // 在「对话」里用哪个专家：这里选，指令开头就带上他的角色设定
        expertOptions.length
          ? h(
              'div',
              { style: { marginTop: 12 }, className: 'rdw-filterrow' },
              h('span', { className: 'rdw-note' }, '用哪个专家帮你看这条需求'),
              h(
                'select',
                {
                  className: 'rdw-input',
                  value: expertValue,
                  'aria-label': '选择专家或专家团',
                  onChange: async (event) => {
                    const value = event.target.value
                    await saveSettings({ expert: value })
                    if (reloadExperts) await reloadExperts()
                    if (setInstruction) setInstruction('')
                  },
                },
                h('option', { value: '' }, '不用专家（普通交付）'),
                ...expertOptions.map((option) => h('option', { key: option.value, value: option.value }, option.label)),
              ),
              expertPick
                ? h(
                    'button',
                    {
                      className: 'rdw-btn',
                      title: '复制这个专家/专家团的开场白，直接贴到左侧对话',
                      onClick: async () => {
                        const intro = expertOpenerText(expertPick)
                        try {
                          await navigator.clipboard.writeText(intro)
                          setToast && setToast('已复制开场白，粘到左侧对话即可以该专家身份开工')
                        } catch {
                          setToast && setToast('剪贴板不可用，复制失败')
                        }
                      },
                    },
                    '复制开场白',
                  )
                : null,
            )
          : null,
        h(
          'div',
          { style: { marginTop: 14 } },
          h('div', { className: 'rdw-note' }, writeBack ? '回写飞书状态（可选）' : '飞书来源：只读'),
          writeBack ? h(
            'div',
            { className: 'rdw-toolbar', style: { marginTop: 6 } },
            ...statuses.map((status) => h('button', { key: status, className: 'rdw-btn', onClick: () => writeBack(status) }, status)),
          ) : null,
        ),
        h(
          'div',
          { style: { marginTop: 14 } },
          h('div', { className: 'rdw-note' }, `工作台执行记录（生成 ${(runs ?? [])[0]?.generated ?? 1} 次）`),
          // D-79：勾了「完成后回写」且尚未沉淀 → 显著提示条 + 一键沉淀（真实消费，不是死开关）
          hasSyncPending()
            ? h(
                'div',
                { className: 'rdw-weknora-pending', role: 'status' },
                h('span', null, '本需求待沉淀到 WeKnora：完成后点右侧「沉淀到 WeKnora」或把状态设为「已完成」会自动弹出沉淀预览。'),
                h('span', { className: 'rdw-grow' }),
                h('button', { className: 'rdw-btn primary', onClick: openSyncPreview }, '立即沉淀'),
              )
            : null,
          (runs ?? []).length
            ? h(
                'div',
                null,
                ...(runs ?? []).map((run) =>
                  h(
                    'div',
                    { key: run.id, className: 'rdw-runrow' },
                    h(
                      'div',
                      null,
                      h(Chip, { tone: run.status === 'done' ? 'ok' : run.status === 'blocked' ? 'err' : '' }, RUN_LABEL[run.status] ?? run.status),
                      h('span', { className: 'rdw-note' }, ` ${formatTime(run.at)}${Number(run.generated ?? 1) > 1 ? ` · 生成 ${run.generated} 次` : ''}${run.note ? ` · ${run.note}` : ''}`),
                    ),
                    h('span', { className: 'rdw-grow' }),
                    // 完成后回写入口：每条执行记录都能「沉淀到 WeKnora」（预览 → 确认 → POST /weknora/sync）
                    h('button', { className: 'rdw-btn', onClick: openSyncPreview }, '沉淀到 WeKnora'),
                    ...RUN_STATUS.map((status) =>
                      h(
                        'button',
                        {
                          key: status.id,
                          className: 'rdw-btn',
                          'aria-pressed': run.status === status.id ? 'true' : 'false',
                          onClick: () => {
                            // D-79：把 run 设为 done 且本需求有「待沉淀」标记 → 自动打开沉淀预览（不静默写库，仍让用户确认）
                            if (status.id === 'done' && hasSyncPending()) openSyncPreview()
                            onUpdateRun(run.id, status.id)
                          },
                        },
                        status.label,
                      ),
                    ),
                  ),
                ),
              )
            : h('div', { className: 'rdw-note', style: { marginTop: 4 } }, '还没有交付记录；点上面的「生成开发指令并复制」会自动记一条。'),
        ),
        // 沉淀预览弹窗：显示将要写回 WeKnora 的标题 + 正文，确认后调 POST /weknora/sync
        syncPreview
          ? h(
              'div',
              { className: 'rdw-mask', role: 'presentation', onClick: () => setSyncPreview(null) },
              h(
                'div',
                { className: 'rdw-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '沉淀到 WeKnora 预览', style: { width: 'min(1100px,96vw)', maxWidth: '96vw' }, onClick: (event) => event.stopPropagation() },
                h('div', { className: 'rdw-modal-head' },
                  h('strong', null, '沉淀到 WeKnora · 预览'),
                  h('span', { className: 'rdw-grow' }),
                  h('button', { className: 'rdw-btn', onClick: () => setSyncPreview(null) }, '取消'),
                  // 右上角 × 关闭
                  h('button', {
                    className: 'rdw-btn',
                    title: '关闭',
                    'aria-label': '关闭',
                    style: { marginLeft: 6, fontSize: 16, lineHeight: 1, padding: '2px 8px' },
                    onClick: () => setSyncPreview(null),
                  }, '×'),
                ),
                // 两栏布局：左栏（变更选择），右栏（文档标题 + 预览/编辑侧边栏）
                h('div', { style: { display: 'flex', gap: 12, alignItems: 'stretch', minHeight: 420 } },
                  h('div', { style: { width: 380, flex: '0 0 380px', display: 'flex', flexDirection: 'column', gap: 4, overflow: 'auto', maxHeight: '70vh' } },
                // 需求：同步文档不再带任何标签（业务线/产品/技能/类型/方案/其他全部取消），此处不再渲染标签选择。
                // OpenSpec 变更选择：搜索 + 分组列表（未归档 / 已归档，各自按更新日期降序），选中后重新生成沉淀正文。
                h('div', { className: 'rdw-note', style: { marginBottom: 4 } }, '选择要沉淀的 OpenSpec 变更（未归档在前、已归档在后，按更新日期降序）：'),
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 } },
                  h('input', {
                    type: 'text',
                    className: 'rdw-input',
                    style: { flex: 1, boxSizing: 'border-box' },
                    value: syncPreview.changeQuery ?? '',
                    placeholder: '模糊搜索变更名…',
                    onChange: (event) => {
                      const q = String(event.target.value ?? '')
                      setSyncPreview((prev) => (prev ? { ...prev, changeQuery: q } : prev))
                    },
                  }),
                  h('button', { className: 'rdw-btn', disabled: syncPreview.buildingDoc || !syncPreview.changeName, onClick: () => regenerateSyncDoc(syncPreview.changeName) }, syncPreview.buildingDoc ? '生成中…' : '重新生成'),
                ),
                (() => {
                  const q = String(syncPreview.changeQuery ?? '').trim().toLowerCase()
                  const hit = (name) => !q || String(name).toLowerCase().includes(q)
                  const active = (Array.isArray(syncPreview.activeChanges) ? syncPreview.activeChanges : []).filter((c) => hit(c.name))
                  const archived = (Array.isArray(syncPreview.archivedChanges) ? syncPreview.archivedChanges : []).filter((c) => hit(c.name))
                  if (!active.length && !archived.length) {
                    return h('div', { className: 'rdw-note', style: { marginBottom: 6 } }, q ? '没有匹配的变更' : '（该项目未发现 openspec/changes 变更，将仅用需求字段生成）')
                  }
                  const row = (c) => h('button', {
                    key: `chg-${c.archived ? 'a' : 'n'}-${c.name}`,
                    type: 'button',
                    className: `rdw-btn${syncPreview.changeName === c.name ? ' primary' : ''}`,
                    style: { display: 'block', width: '100%', textAlign: 'left', marginBottom: 3, fontSize: 12, padding: '3px 8px' },
                    title: c.mtime ? `更新于 ${String(c.mtime).slice(0, 10)}` : '',
                    onClick: () => regenerateSyncDoc(c.name),
                  }, `${syncPreview.changeName === c.name ? '✓ ' : ''}${c.name}${c.mtime ? `  ·  ${String(c.mtime).slice(0, 10)}` : ''}`)
                  const group = (label, list) => list.length
                    ? h('div', { style: { marginBottom: 6 } },
                        h('div', { className: 'rdw-note', style: { fontWeight: 600, marginBottom: 3 } }, `${label}（${list.length}）`),
                        h('div', { style: { maxHeight: 140, overflow: 'auto', border: '1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09))', borderRadius: 6, padding: 4 } }, ...list.map(row)),
                      )
                    : null
                  return h('div', null, group('未归档', active), group('已归档', archived))
                })(),
                  ),
                  // 右栏：文档预览 / 编辑（侧边栏）
                  h('div', { style: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 } },
                // 文档标题：可在预览页直接编辑（同步时用编辑后的标题）。
                h('div', { className: 'rdw-note', style: { marginBottom: 4 } }, '文档标题（可编辑）：'),
                h('input', {
                  type: 'text',
                  className: 'rdw-input',
                  style: { width: '100%', boxSizing: 'border-box', marginBottom: 6 },
                  value: syncPreview.title ?? '',
                  placeholder: '文档标题',
                  onChange: (event) => {
                    const next = String(event.target.value ?? '')
                    setSyncPreview((prev) => (prev ? { ...prev, title: next } : prev))
                  },
                }),
                syncPreview.docError
                  ? h('div', { className: 'rdw-note', style: { marginBottom: 4, color: 'var(--dsw-alias-state-warning-primary,#e0a030)' } }, syncPreview.docError)
                  : null,
                // 文档正文：默认「预览」渲染 Markdown，可切「编辑」改源码（用户可预览并修改后再推送）。
                h('div', { className: 'rdw-toolbar', style: { marginBottom: 4, gap: 6 } },
                  h('button', { className: `rdw-btn${(syncPreview.docMode ?? 'preview') === 'preview' ? ' primary' : ''}`, style: { padding: '2px 10px', fontSize: 12 }, onClick: () => setSyncPreview((prev) => (prev ? { ...prev, docMode: 'preview' } : prev)) }, '预览'),
                  h('button', { className: `rdw-btn${syncPreview.docMode === 'edit' ? ' primary' : ''}`, style: { padding: '2px 10px', fontSize: 12 }, onClick: () => setSyncPreview((prev) => (prev ? { ...prev, docMode: 'edit' } : prev)) }, '编辑'),
                  h('span', { className: 'rdw-grow' }),
                  h('span', { className: 'rdw-note' }, `${String(syncPreview.doc.content ?? '').length} 字`),
                ),
                (syncPreview.docMode === 'edit')
                  ? h('textarea', {
                      className: 'rdw-input',
                      style: { width: '100%', flex: 1, minHeight: 320, maxHeight: '62vh', boxSizing: 'border-box', fontFamily: 'monospace', fontSize: 12, whiteSpace: 'pre-wrap', overflow: 'auto', resize: 'vertical' },
                      value: syncPreview.doc.content,
                      onChange: (event) => {
                        const next = String(event.target.value ?? '')
                        setSyncPreview((prev) => (prev ? { ...prev, doc: { ...prev.doc, content: next } } : prev))
                      },
                    })
                  : h('div', {
                      className: 'rdw-md-preview',
                      style: { flex: 1, minHeight: 320, maxHeight: '62vh', overflow: 'auto', padding: '8px 12px', border: '1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.09))', borderRadius: 8, background: 'var(--dsw-alias-bg-base,#16181d)', fontSize: 13, lineHeight: 1.6 },
                      dangerouslySetInnerHTML: { __html: renderMarkdownToHtml(syncPreview.doc.content) },
                    }),
                h('div', { className: 'rdw-toolbar', style: { marginTop: 8 } },
                  h('span', { className: 'rdw-grow' }),
                  h('button', { className: 'rdw-btn primary', disabled: syncBusy, onClick: confirmSync }, syncBusy ? '沉淀中…' : '确认沉淀'),
                ),
                  ),
                ),
              ),
            )
          : null,
        toast ? h('div', { className: 'rdw-note', style: { marginTop: 12, color: 'var(--dsw-alias-state-success-primary,#3ecf8e)' } }, toast) : null,
      )
    }

    /* ------------------------------------------------------- 总览（跨表） */

    function OverviewModule({ overview, loading, onRefresh, onOpenTable, runs, onUpdateRun, onAddModule, projectDir }) {
      const tables = overview?.tables ?? []
      return h(
        'div',
        { className: 'rdw-body' },
        h(
          'div',
          { className: 'rdw-head' },
          h('h2', null, '总览'),
          h('span', { className: 'rdw-count' }, loading ? '统计中…' : `${tables.length} 张表`),
          projectDir ? h(Chip, null, projectDir.split(/[\\/]/).filter(Boolean).pop()) : null,
          h('span', { className: 'rdw-grow' }),
          h('button', { className: 'rdw-btn', onClick: onAddModule }, '＋ 添加模块'),
          h('button', { className: 'rdw-btn', onClick: onRefresh, disabled: loading }, '刷新'),
        ),
        h(
          'div',
          { className: 'rdw-scroll' },
          tables.length
            ? null
            : h('div', { className: 'rdw-empty' }, '项目里还没有配到飞书表；先在「设置」里选项目目录，或粘贴多维表格链接'),
          (overview?.dropped ?? []).length
            ? h(
                'div',
                { className: 'rdw-card', style: { marginBottom: 10, borderColor: 'rgba(255,196,0,.28)' } },
                h(
                  'div',
                  { className: 'rdw-toolbar' },
                  h('strong', null, `有 ${overview.dropped.length} 张表没被认出来`),
                  h('span', { className: 'rdw-grow' }),
                  h('span', { className: 'rdw-count' }, '原因列在下面，不会静默丢弃'),
                ),
                ...overview.dropped.map((entry) =>
                  h('div', { key: entry.key, className: 'rdw-note', style: { marginTop: 4 } }, `${entry.label}：${entry.reason}${entry.configPath ? `（配置：${entry.configPath}）` : ''}`)),
              )
            : null,
          ...tables.map((table) =>
            h(
              'div',
              { key: table.key, className: 'rdw-card rdw-tablecard' },
              h(
                'div',
                { className: 'rdw-toolbar' },
                h('strong', null, table.label),
                table.tableName ? h(Chip, null, table.tableName) : null,
                h('span', { className: 'rdw-count' }, table.total ? `${table.total} 条` : '0 条（表内暂无记录）'),
                h('span', { className: 'rdw-grow' }),
                h('button', { className: 'rdw-btn', onClick: () => onOpenTable(table.key) }, '打开'),
              ),
              table.error
                ? h('div', { className: 'rdw-error' }, h('div', null, table.error), table.detail ? h('pre', { className: 'rdw-pre' }, String(table.detail).slice(0, 400)) : null)
                : h(
                    'div',
                    null,
                    table.progress
                      ? h(
                          'div',
                          null,
                          h(
                            'div',
                            { className: 'rdw-toolbar' },
                            h('span', { className: 'rdw-note' }, `按「${table.progress.field}」`),
                            h('span', { className: 'rdw-grow' }),
                            h('span', { className: 'rdw-count' }, `完成 ${table.progress.done} · 进行 ${table.progress.active} · 待办 ${table.progress.todo} · ${table.progress.percent}%`),
                          ),
                          h('div', { className: 'rdw-bar' }, h('i', { style: { width: `${table.progress.percent}%` } })),
                          h(
                            'div',
                            { className: 'rdw-buckets' },
                            ...table.progress.buckets.slice(0, 10).map((bucket) => h(Chip, { key: bucket.value, tone: statusTone(bucket.value) }, `${bucket.value} ${bucket.count}`)),
                          ),
                        )
                      : h('div', { className: 'rdw-note' }, '这张表没有可统计的「状态/进度」字段'),
                    (table.sample ?? []).length
                      ? h(
                          'ul',
                          { className: 'rdw-samplelist' },
                          ...table.sample.map((item) =>
                            h(
                              'li',
                              { key: item.id || item.title },
                              h('span', { className: 'rdw-sample-title' }, `${item.code ? `${item.code} ` : ''}${item.title}`),
                              h('span', { className: 'rdw-note' }, ` ${item.status || ''}${item.owner ? ` @${item.owner}` : ''}`),
                            ),
                          ),
                        )
                      : null,
                  ),
            ),
          ),
          h(
            'div',
            { className: 'rdw-head', style: { marginTop: 18 } },
            h('h2', null, '工作台执行记录'),
            h('span', { className: 'rdw-count' }, `${(runs ?? []).length} 条`),
          ),
          h('div', { className: 'rdw-note', style: { marginBottom: 8 } }, '一个任务只留一条记录：再点一次「生成开发指令并复制」会更新这一条（次数 +1），不会多出一条。做完可以直接在这里标记结果。'),
          (runs ?? []).length
            ? h(
                'div',
                null,
                ...(runs ?? []).map((run) =>
                  h(
                    'div',
                    { key: run.id, className: 'rdw-runrow' },
                    h(
                      'div',
                      null,
                      h('strong', null, run.title),
                      h(
                        'div',
                        { className: 'rdw-note' },
                        `${formatTime(run.at)}${run.tableKey ? ` · ${run.tableKey}` : ''}${run.projectDir ? ` · ${run.projectDir.split(/[\\/]/).filter(Boolean).pop()}` : ''}${Number(run.generated ?? 1) > 1 ? ` · 生成 ${run.generated} 次` : ''}${run.note ? ` · ${run.note}` : ''}`,
                      ),
                    ),
                    h('span', { className: 'rdw-grow' }),
                    ...RUN_STATUS.map((status) =>
                      h(
                        'button',
                        { key: status.id, className: 'rdw-btn', 'aria-pressed': run.status === status.id ? 'true' : 'false', onClick: () => onUpdateRun(run.id, status.id) },
                        status.label,
                      ),
                    ),
                  ),
                ),
              )
            : h('div', { className: 'rdw-empty' }, '还没有执行记录'),
        ),
      )
    }

    /* ----------------------------------------------------- 技能与规范模块 */

    /** 项目开发：把开发任务表的状态 + 工作台自己的 AI 执行记录合在一起看进度。 */
    function DevModule({ state, tables, runs, reloadRuns, onOpenTable, expertData }) {
      const [data, setData] = useState(null)
      const [loading, setLoading] = useState(false)
      const [failure, setFailure] = useState(null)
      const [toast, setToast] = useState('')
      const taskTable = (tables ?? []).find((table) => table.kind === 'task') ?? null

      const load = useCallback(async () => {
        if (!taskTable) return
        setLoading(true)
        setFailure(null)
        try {
          setData(await api(`/records?table=${encodeURIComponent(taskTable.key)}`))
        } catch (error) {
          setFailure({ message: error.message, detail: error.payload?.detail })
        } finally {
          setLoading(false)
        }
      }, [taskTable?.key])

      useEffect(() => {
        load()
      }, [load])

      const items = data?.items ?? []
      const statusField = data?.table?.fieldMap?.status || '状态'

      /** AI 进度口径：任务自己的状态分桶 + 每个任务的执行记录最新状态。 */
      const progress = useMemo(() => {
        const summary = summarizeBuckets(items, statusField)
        const buckets = summary?.buckets ?? []
        const rows = items.map((item) => ({ item, badge: runBadge(item, runs) }))
        const ai = { handed: 0, running: 0, done: 0, blocked: 0, none: 0 }
        for (const row of rows) {
          if (!row.badge) ai.none += 1
          else if (row.badge.tone === 'done') ai.done += 1
          else if (row.badge.tone === 'active') ai.running += 1
          else if (row.badge.tone === 'blocked') ai.blocked += 1
          else ai.handed += 1
        }
        // 一条任务算「已完成」：表里状态是完成态，或工作台记到 AI 已交付完成（同一条只算一次）
        const finished = rows.filter(({ item, badge }) => {
          if (badge?.tone === 'done') return true
          const value = String(item.fields?.[statusField] ?? item.status ?? '')
          return /完成|已交付|done|closed/i.test(value)
        }).length
        return { buckets, rows, ai, percent: items.length ? Math.min(100, Math.round((finished / items.length) * 100)) : 0, summary }
      }, [items, runs, statusField])

      const copyInstruction = async (item) => {
        const text = buildInstruction(item, state?.settings ?? {}, [], resolveExpertPick(state?.settings ?? {}, expertData))
        try {
          await navigator.clipboard.writeText(text)
          setToast(`已复制「${item.title}」的开发指令`)
        } catch {
          setToast('剪贴板不可用，复制失败')
        }
      }

      return h(
        'div',
        { className: 'rdw-body' },
        h(
          'div',
          { className: 'rdw-head' },
          h('h2', null, '项目开发'),
          h('span', { className: 'rdw-count' }, loading ? '读取中…' : `${items.length} 个开发任务 · 整体完成度 ${progress.percent}%`),
          h('span', { className: 'rdw-grow' }),
          h('button', { className: 'rdw-btn', onClick: () => { load(); reloadRuns && reloadRuns() } }, '刷新'),
          taskTable ? h('button', { className: 'rdw-btn', onClick: () => onOpenTable && onOpenTable(taskTable.key) }, '在任务表里看') : null,
        ),
        !taskTable
          ? h('div', { className: 'rdw-empty' }, '还没认到开发任务表（项目里要有 .dev-task-sources.json）。先在「设置」里选项目目录。')
          : failure
            ? h('div', { className: 'rdw-error' }, `${failure.message}${failure.detail ? `：${String(failure.detail).slice(0, 300)}` : ''}`)
            : h(
                'div',
                { className: 'rdw-scroll' },
                toast ? h('div', { className: 'rdw-note', style: { marginBottom: 8 } }, toast) : null,
                h(
                  'div',
                  { className: 'rdw-card' },
                  h(
                    'div',
                    { className: 'rdw-toolbar' },
                    h('strong', null, '任务进度'),
                    h('span', { className: 'rdw-grow' }),
                    h('span', { className: 'rdw-note' }, `按「${statusField}」统计`),
                  ),
                  h('div', { className: 'rdw-bar' }, h('i', { style: { width: `${progress.percent}%` } })),
                  h(
                    'div',
                    { className: 'rdw-checks', style: { marginTop: 8 } },
                    ...progress.buckets.map((bucket) => h('span', { key: bucket.value, className: 'rdw-chip' }, `${bucket.value} ${bucket.count}`)),
                    progress.buckets.length ? null : h('span', { className: 'rdw-note' }, '这张表里还没有可统计的状态'),
                  ),
                ),
                h(
                  'div',
                  { className: 'rdw-card', style: { marginTop: 10 } },
                  h(
                    'div',
                    { className: 'rdw-toolbar' },
                    h('strong', null, 'AI 开发进度'),
                    h('span', { className: 'rdw-grow' }),
                    h('span', { className: 'rdw-note' }, '来自工作台自己的执行记录（交付/进行中/已完成/受阻）'),
                  ),
                  h(
                    'div',
                    { className: 'rdw-checks' },
                    h('span', { className: 'rdw-chip' }, `已交付 ${progress.ai.handed}`),
                    h('span', { className: 'rdw-chip warn' }, `进行中 ${progress.ai.running}`),
                    h('span', { className: 'rdw-chip ok' }, `已完成 ${progress.ai.done}`),
                    h('span', { className: 'rdw-chip err' }, `受阻 ${progress.ai.blocked}`),
                    h('span', { className: 'rdw-chip' }, `还没交给 AI ${progress.ai.none}`),
                  ),
                ),
                h('div', { className: 'rdw-toolbar', style: { marginTop: 12 } }, h('strong', null, `任务清单（${items.length}）`)),
                items.length
                  ? h(
                      'div',
                      { className: 'rdw-devlist' },
                      ...progress.rows.map(({ item, badge }) =>
                        h(
                          'div',
                          { key: item.id || item.title, className: 'rdw-devrow', title: '点一下复制开发指令', onClick: () => copyInstruction(item) },
                          h('span', { className: 'rdw-devcell', style: { flex: '0 0 120px' } }, item.code || item.fields?.['任务编号'] || '-'),
                          h('span', { className: 'rdw-devcell', style: { flex: '1 1 auto' } }, item.title),
                          h('span', { className: 'rdw-devcell', style: { flex: '0 0 90px' } }, item.status || '-'),
                          h('span', { className: 'rdw-devcell', style: { flex: '0 0 150px' } }, item.module || item.owner || '-'),
                          h(
                            'span',
                            { className: 'rdw-devcell', style: { flex: '0 0 130px' } },
                            badge ? h('span', { className: `rdw-kcard-badge tone-${badge.tone}`, style: { position: 'static' } }, h('b', null, badge.label), badge.count > 1 ? h('span', null, `×${badge.count}`) : null) : h('span', { className: 'rdw-note' }, '未开始'),
                          ),
                          h('span', { className: 'rdw-devcell rdw-note', style: { flex: '0 0 110px' } }, badge ? formatTime(badge.at) : '-'),
                        ),
                      ),
                    )
                  : h('div', { className: 'rdw-empty' }, '开发任务表里还没有记录。把需求交付给 AI 后，这里会显示每个任务的状态和 AI 进度。'),
                h('div', { className: 'rdw-note', style: { marginTop: 8 } }, '点任意一行 = 复制这条任务的开发指令，直接贴给 AI。'),
                // 任务表为空时也让人看到 AI 到底动过什么：直接列工作台的执行记录
                h(
                  'div',
                  { className: 'rdw-card', style: { marginTop: 10 } },
                  h(
                    'div',
                    { className: 'rdw-toolbar' },
                    h('strong', null, `最近 AI 执行记录（${(runs ?? []).length}）`),
                    h('span', { className: 'rdw-grow' }),
                    h('span', { className: 'rdw-note' }, '交付/进行中/已完成/受阻都在这里'),
                  ),
                  (runs ?? []).length
                    ? h(
                        'div',
                        { className: 'rdw-devlist' },
                        ...[...runs]
                          .sort((left, right) => Number(right.at ?? 0) - Number(left.at ?? 0))
                          .slice(0, 10)
                          .map((run) =>
                            h(
                              'div',
                              { key: run.id ?? `${run.at}-${run.title}`, className: 'rdw-devrow' },
                              h('span', { className: 'rdw-devcell', style: { flex: '0 0 96px' } }, RUN_LABEL[run.status] ?? run.status ?? '-'),
                              h('span', { className: 'rdw-devcell', style: { flex: '1 1 auto' } }, String(run.title ?? '')),
                              h('span', { className: 'rdw-devcell rdw-note', style: { flex: '0 0 110px' } }, run.at ? formatTime(run.at) : '-'),
                            ),
                          ),
                      )
                    : h('div', { className: 'rdw-note' }, '还没有执行记录。在需求/任务里点「交付给 AI」后，这里会记下每次交付的进度。'),
                ),
              ),
      )
    }

    /**
     * 专家与专家团：参考 WorkBuddy 的模式 —— 专家 = 一份角色定义文件（agents/<id>.md），
     * 专家团 = 一个团长带若干专家；在这里选中哪个，交付指令就带上谁的角色设定。
     */
    function ExpertsModule({ state, reloadState, uiWorkspace, expertData, reloadExperts, service }) {
      const [data, setData] = useState(null)
      const [failure, setFailure] = useState(null)
      const [openFile, setOpenFile] = useState(null)
      const [content, setContent] = useState('')
      const [toast, setToast] = useState('')
      const [tab, setTab] = useState('')
      const [draft, setDraft] = useState({
        id: '',
        displayName: '',
        profession: '',
        description: '',
        abilities: '',
        flow: '',
        outputs: '',
        cautions: '',
        scope: 'harness',
        convention: '.claude',
      })
      const [teamDraft, setTeamDraft] = useState({ id: '', name: '', profession: '', description: '', lead: '', members: [], flow: '', scope: 'harness' })
      const [teamFailure, setTeamFailure] = useState(null)
      // 「AI 直接创建」（页面内完成）与「发到对话里做」共用的槽位，追加在末尾，别打乱已有序号。
      const [aiTab, setAiTab] = useState('')
      const [aiDraft, setAiDraft] = useState({ description: '', id: '', displayName: '', scope: 'harness' })
      const [aiNote, setAiNote] = useState('')
      const [aiPrompt, setAiPrompt] = useState('')
      const [aiBusy, setAiBusy] = useState(false)
      const [aiResult, setAiResult] = useState(null)
      // 失败要说清楚（ChatGPT 说的「点了没反应」多半是这里只改小字提示）
      const [aiNoteTone, setAiNoteTone] = useState('')
      const [aiFailure, setAiFailure] = useState(null)
      const settings = state?.settings ?? {}
      const live = expertData ?? data

      const load = useCallback(async () => {
        setFailure(null)
        try {
          const next = await api('/experts')
          setData(next)
          return next
        } catch (error) {
          setFailure({ message: error.message })
          return null
        }
      }, [])

      useEffect(() => {
        load()
      }, [load, settings.projectDir])

      const refresh = async () => {
        await load()
        if (reloadExperts) await reloadExperts()
      }

      const open = async (file) => {
        setOpenFile(file)
        setContent('读取中…')
        try {
          const result = await api(`/skill?path=${encodeURIComponent(file.path)}`)
          setContent(result.text ?? '')
        } catch (error) {
          setContent(`读取失败：${error.message}`)
        }
      }

      const pick = async (value) => {
        await api('/settings', { method: 'POST', body: JSON.stringify({ expert: value }) })
        notifySettingsChanged({ expert: value })
        setToast(value ? '已选中：以后交付给 AI 会自动带上这个角色' : '已改为「不用专家」')
        if (reloadState) await reloadState()
        if (reloadExperts) await reloadExperts()
      }

      /** 打开「交给 AI 完善」面板（专家/专家团）。 */
      const openAi = (kind) => {
        setAiNote('')
        setAiNoteTone('')
        setAiFailure(null)
        setAiPrompt('')
        setAiResult(null)
        setToast('')
        if (aiTab === kind) {
          setAiTab('')
          return
        }
        setTab('')
        setAiTab(kind)
        setAiDraft({ description: '', id: '', displayName: '', scope: aiDraft.scope || 'harness' })
      }

      /**
       * 首选路径：**在这个页面里直接创建**。
       * 工作台调宿主的 llm 服务把这句话完善成结构化草稿，自己按标准格式落盘 ——
       * 不经过右侧对话，也不需要复制任何提示词。
       */
      const aiCreateNow = async () => {
        const isTeam = aiTab === 'team'
        const description = String(aiDraft.description ?? '').trim()
        if (!description) {
          setAiNote('先用一句话说清你要谁（比如「一个盯支付对账的后端专家」），剩下的 AI 补齐。')
          setAiNoteTone('error')
          return
        }
        setAiBusy(true)
        setAiResult(null)
        setAiNote('AI 正在按专业流程完善…（这个页面会直接出结果，不用管右侧对话）')
        setAiNoteTone('')
        try {
          const result = await api('/ai/create', {
            method: 'POST',
            body: JSON.stringify({
              kind: isTeam ? 'team' : 'expert',
              description,
              scope: aiDraft.scope,
              id: aiDraft.id,
              displayName: aiDraft.displayName,
            }),
          })
          setAiResult(result)
          setAiNote(`✓ 已创建：${result.name || result.id}`)
          setAiNoteTone('ok')
          if (refresh) await refresh()
        } catch (error) {
          // 失败一定要看得出来：以前这条只改了小字提示，AI 明明写出了完整草稿却因为落盘目录
          // 解析不到而失败时，界面看上去像「点了没反应」。
          const message = String(error?.message ?? error)
          const detail = error?.payload ?? null
          setAiNote(`没创建成功：${message}`)
          setAiNoteTone('error')
          setAiFailure({ message, detail })
        } finally {
          setAiBusy(false)
        }
      }

      /**
       * 备选路径：把内置养成指令发进当前对话（agent 模式），由对话里的 AI 落盘。
       * 宿主没给「直接调模型」能力时用这条；发不出去再退回复制。
       */
      const aiCreate = async () => {
        const isTeam = aiTab === 'team'
        const description = String(aiDraft.description ?? '').trim()
        if (!description) {
          setAiNote('先用一句话说清你要谁（比如「一个盯支付对账的后端专家」），剩下的交给 AI 补齐。')
          return
        }
        const scope = aiDraft.scope === 'project' ? 'project' : 'harness'
        const dir = String((scope === 'project' ? live?.targets?.project?.dir : live?.targets?.harness?.dir) ?? '')
        const teamFile = String((live?.teamFiles ?? []).find((file) => file.scope === scope)?.path ?? '')
        const prompt = expertEnrichmentPrompt({
          mode: isTeam ? 'team' : 'expert',
          description,
          id: aiDraft.id,
          displayName: aiDraft.displayName,
          dir,
          teamFile,
          existingExperts: live?.experts ?? [],
        })
        setAiPrompt(prompt)
        setAiNote('正在把这份养成指令发进当前对话…')
        const session = await api('/composer/session').catch(() => ({}))
        const sent = await promptCurrentSession(service?.sessions, session?.sessionId, prompt)
        if (sent.ok) {
          setAiNote(`已开启 agent 模式：AI 正按专业流程完善这位${isTeam ? '专家团' : '专家'}并直接落盘，完成后点「重新扫描」就能选它。`)
          setAiTab('')
          setAiPrompt('')
          return
        }
        try {
          await navigator.clipboard.writeText(prompt)
          setAiNote(`没能自动发进对话（${sent.reason}），已把这份养成指令复制到剪贴板：粘到右侧对话发出去，AI 一样会按流程做完并落盘。`)
        } catch {
          setAiNote(`没能自动发进对话（${sent.reason}），剪贴板也不可用：下面这份指令可以手动复制到右侧对话。`)
        }
      }

      const createExpert = async () => {
        setToast('')
        setFailure(null)
        try {
          const result = await api('/expert/create', { method: 'POST', body: JSON.stringify({ ...draft, overwrite: false }) })
          setToast(`已创建专家「${result.id}」：${result.path}`)
          setDraft({ ...draft, id: '', displayName: '', profession: '', description: '', abilities: '', flow: '', outputs: '', cautions: '' })
          await refresh()
        } catch (error) {
          setFailure({ message: error.message })
        }
      }

      const createTeam = async () => {
        setTeamFailure(null)
        setToast('')
        try {
          const result = await api('/team/create', { method: 'POST', body: JSON.stringify({ ...teamDraft, lead: teamDraft.lead || teamDraft.members[0] || '' }) })
          setToast(`已创建专家团「${result.name ?? result.id}」：${result.path}`)
          setTeamDraft({ ...teamDraft, id: '', name: '', profession: '', description: '', lead: '', members: [], flow: '' })
          await refresh()
        } catch (error) {
          setTeamFailure({ message: error.message })
        }
      }

      const experts = live?.experts ?? []
      const teams = live?.teams ?? []
      const groups = useMemo(() => {
        const map = new Map()
        const label = { local: '工作台本地角色（优先级最高）', harness: 'DeepSeek Harness 通用专家（所有项目可用）', global: '全局专家（用户级）', project: '当前项目专家', custom: '自定义' }
        for (const expert of experts) {
          const key = label[expert.scope] ?? expert.scope
          if (!map.has(key)) map.set(key, [])
          map.get(key).push(expert)
        }
        return [...map.entries()]
      }, [experts])
      const toggleMember = (id) =>
        setTeamDraft((current) => ({ ...current, members: current.members.includes(id) ? current.members.filter((member) => member !== id) : [...current.members, id] }))

      return h(
        'div',
        { className: 'rdw-body' },
        h(
          'div',
          { className: 'rdw-head' },
          h('h2', null, '专家与专家团'),
          h('span', { className: 'rdw-count' }, `${experts.length} 位专家 · ${teams.length} 个专家团`),
          h('span', { className: 'rdw-grow' }),
          h('button', { className: `rdw-btn${aiTab === 'expert' || tab === 'expert' ? ' is-primary' : ''}`, onClick: () => openAi('expert') }, '＋ 新建专家'),
          h('button', { className: `rdw-btn${aiTab === 'team' || tab === 'team' ? ' is-primary' : ''}`, onClick: () => openAi('team') }, '＋ 新建专家团'),
          h('button', { className: 'rdw-btn', onClick: refresh }, '重新扫描'),
        ),
        h(
          'div',
          { className: 'rdw-card' },
          h('div', { className: 'rdw-toolbar' }, h('strong', null, '当前交付用哪个角色'), h('span', { className: 'rdw-grow' }), h('span', { className: 'rdw-note' }, '在「生成开发指令」和「复制开场白」里生效')),
          h(
            'div',
            { className: 'rdw-checks' },
            h('button', { className: `rdw-btn${!settings.expert ? ' is-primary' : ''}`, onClick: () => pick('') }, '不用专家（普通交付）'),
            ...experts.map((expert) => h('button', { key: `a-${expert.agentId}`, className: `rdw-btn${settings.expert === `agent:${expert.agentId}` ? ' is-primary' : ''}`, onClick: () => pick(`agent:${expert.agentId}`) }, `专家 · ${expertLabel(expert)}`)),
            ...teams.map((team) => h('button', { key: `t-${team.id}`, className: `rdw-btn${settings.expert === `team:${team.id}` ? ' is-primary' : ''}`, onClick: () => pick(`team:${team.id}`) }, `专家团 · ${team.name}`)),
          ),
          toast ? h('div', { className: 'rdw-note', style: { marginTop: 8 } }, toast) : null,
          failure ? h('div', { className: 'rdw-error' }, failure.message) : null,
        ),
        aiTab
          ? h(
              'div',
              { className: 'rdw-card rdw-config' },
              h(
                'div',
                { className: 'rdw-toolbar' },
                h('strong', null, aiTab === 'team' ? '新建专家团 · 交给 AI 完善' : '新建专家 · 交给 AI 完善'),
                h('span', { className: 'rdw-grow' }),
                h('span', { className: 'rdw-note' }, '你只说一句，细节由 AI 按专业流程补齐'),
              ),
              h('div', { className: 'rdw-note' }, '你想让这位' + (aiTab === 'team' ? '专家团' : '专家') + '干什么？（一句话就够，不用填技术字段）'),
              h('textarea', {
                className: 'rdw-input',
                style: { width: '100%', minHeight: 64, marginTop: 6 },
                value: aiDraft.description,
                placeholder: aiTab === 'team' ? '比如：要一个从需求分析→后端实现→代码评审一条龙交付的团队' : '比如：一个盯支付对账的后端专家，熟悉对账差异排查和批量修复',
                'aria-label': aiTab === 'team' ? '一句话描述你要的专家团' : '一句话描述你要的专家',
                onChange: (event) => setAiDraft({ ...aiDraft, description: event.target.value }),
              }),
              h(
                'div',
                { className: 'rdw-filterrow', style: { marginTop: 8 } },
                h('span', { className: 'rdw-note' }, '写到哪'),
                h(
                  'select',
                  { className: 'rdw-input', value: aiDraft.scope, 'aria-label': '专家写到哪', onChange: (event) => setAiDraft({ ...aiDraft, scope: event.target.value }) },
                  h('option', { value: 'local' }, `工作台本地（优先级最高）：${live?.targets?.local?.dir || '取不到工作台配置根'}`),
                  h('option', { value: 'harness' }, `通用（所有项目可用）：${live?.targets?.harness?.dir || '取不到 DSH_HOME'}`),
                  h('option', { value: 'project' }, `只放当前项目：${live?.targets?.project?.dir || '先选项目目录'}`),
                ),
              ),
              h(
                'div',
                { className: 'rdw-filterrow', style: { marginTop: 6 } },
                h('span', { className: 'rdw-note' }, '标识（可留空，AI 自己取）'),
                h('input', { className: 'rdw-input', value: aiDraft.id, placeholder: 'payment-reconcile-expert', 'aria-label': 'AI 专家标识', onChange: (event) => setAiDraft({ ...aiDraft, id: event.target.value }) }),
                aiTab === 'expert'
                  ? h('span', { className: 'rdw-note' }, '显示名（可留空）')
                  : null,
                aiTab === 'expert'
                  ? h('input', { className: 'rdw-input', value: aiDraft.displayName, placeholder: '老付', 'aria-label': 'AI 专家显示名', onChange: (event) => setAiDraft({ ...aiDraft, displayName: event.target.value }) })
                  : null,
              ),
              h(
                'div',
                { className: 'rdw-note', style: { marginTop: 8 } },
                aiTab === 'team'
                  ? `AI 会把专家团条目写进：${(live?.teamFiles ?? []).find((file) => file.scope === aiDraft.scope)?.path || '（取不到路径）'}，缺的成员专家也会一并补齐。`
                  : `AI 会把这位专家写成标准角色定义文件，落盘目录：${aiDraft.scope === 'project' ? live?.targets?.project?.dir || '（先选项目目录）' : live?.targets?.harness?.dir || '（取不到 DSH_HOME）'}`,
              ),
              h('div', { className: 'rdw-note', style: { marginTop: 4 } }, '它不会反问你，会自己按专业判断补齐细节，并把假设写在文件末尾的「我的假设」里。'),
              h(
                'div',
                { className: 'rdw-toolbar', style: { marginTop: 10 } },
                h('button', { className: 'rdw-btn is-primary', disabled: aiBusy ? true : undefined, onClick: aiCreateNow }, aiBusy ? 'AI 正在完善…' : 'AI 直接创建'),
                h('button', { className: 'rdw-btn', disabled: aiBusy ? true : undefined, onClick: aiCreate }, '发到对话里做'),
                h('button', { className: 'rdw-btn', onClick: () => { setAiTab(''); setTab(aiTab) } }, '我自己填（高级）'),
                h('button', { className: 'rdw-btn', onClick: () => setAiTab('') }, '取消'),
              ),
              h('div', { className: 'rdw-note', style: { marginTop: 4 } }, '「AI 直接创建」在这个页面里就完成（工作台自己调模型并落盘），不需要去外面复制任何提示词。'),
              aiNote
                ? h(
                    'div',
                    {
                      className: 'rdw-note',
                      style: {
                        marginTop: 8,
                        ...(aiNoteTone === 'error'
                          ? { color: '#ff8a80', border: '1px solid rgba(255,110,100,.45)', borderRadius: 8, padding: '8px 10px', background: 'rgba(255,110,100,.08)' }
                          : aiNoteTone === 'ok'
                            ? { color: '#7ee2a8' }
                            : {}),
                      },
                    },
                    aiNote,
                  )
                : null,
              aiFailure?.detail
                ? h(
                    'div',
                    { className: 'rdw-card', style: { marginTop: 8, borderColor: 'rgba(255,110,100,.35)' } },
                    h('div', { className: 'rdw-note' }, '模型已经把角色写出来了，只是没落盘。原文如下，可复制到「我自己填（高级）」里用：'),
                    h('pre', { className: 'rdw-pre', style: { maxHeight: 220, overflow: 'auto' } }, String(aiFailure.detail.draft ? JSON.stringify(aiFailure.detail.draft, null, 2) : aiFailure.detail.raw ?? '')),
                  )
                : null,
              aiResult
                ? h(
                    'div',
                    { className: 'rdw-card', style: { marginTop: 8 } },
                    h(
                      'div',
                      { className: 'rdw-toolbar' },
                      h('strong', null, `✓ ${aiResult.kind === 'team' ? '专家团' : '专家'}已创建：${aiResult.name || aiResult.id}`),
                      h('span', { className: 'rdw-grow' }),
                      h(
                        'button',
                        { className: 'rdw-btn is-primary', onClick: () => pick(`${aiResult.kind === 'team' ? 'team' : 'agent'}:${aiResult.id}`) },
                        '选它开工',
                      ),
                      h('button', { className: 'rdw-btn', onClick: () => setAiTab('') }, '完成'),
                    ),
                    h('div', { className: 'rdw-note' }, `落盘：${aiResult.path}`),
                    aiResult.kind === 'team' ? h('div', { className: 'rdw-note' }, `成员 ${(aiResult.members ?? []).length} 位：${(aiResult.members ?? []).join('、')}`) : null,
                    h('div', { className: 'rdw-note' }, `模型：${aiResult.model || '默认'}${(aiResult.created ?? []).length > 1 ? ` · 这次共写入 ${aiResult.created.length} 个文件` : ''}`),
                    (aiResult.assumptions ?? []).length
                      ? h('div', { className: 'rdw-note' }, `AI 替他做的假设：${(aiResult.assumptions ?? []).join('；')}`)
                      : null,
                  )
                : null,
              aiPrompt ? h('textarea', { className: 'rdw-input', style: { width: '100%', minHeight: 120, marginTop: 6 }, value: aiPrompt, readOnly: true, 'aria-label': '养成指令（可手动复制）' }) : null,
            )
          : null,
        tab === 'expert'
          ? h(
              'div',
              { className: 'rdw-card rdw-config' },
              h('div', { className: 'rdw-toolbar' }, h('strong', null, '新建专家'), h('span', { className: 'rdw-note' }, draft.scope === 'harness' ? `写进 ${live?.targets?.harness?.dir || '（取不到 DSH_HOME）'}` : `写进 ${live?.targets?.project?.dir || '（先选项目目录）'}`)),
              h(
                'div',
                { className: 'rdw-filterrow' },
                h('span', { className: 'rdw-note' }, '标识（小写字母/数字/连字符）'),
                h('input', { className: 'rdw-input', value: draft.id, placeholder: 'java-backend-expert', 'aria-label': '专家标识', onChange: (event) => setDraft({ ...draft, id: event.target.value }) }),
                // 界面上专家统一显示成「别名 · 职务」，两个字段都由使用者自己填。
                h('span', { className: 'rdw-note' }, '别名'),
                h('input', { className: 'rdw-input', value: draft.displayName, placeholder: '老周（随便起，团队里怎么称呼他）', 'aria-label': '专家别名', onChange: (event) => setDraft({ ...draft, displayName: event.target.value }) }),
                h('span', { className: 'rdw-note' }, '职务'),
                h('input', { className: 'rdw-input', value: draft.profession, placeholder: '产品经理 · 需求分析与详细设计', 'aria-label': '专家职务', onChange: (event) => setDraft({ ...draft, profession: event.target.value }) }),
                draft.displayName || draft.profession
                  ? h(
                      'span',
                      { className: 'rdw-note', style: { flexBasis: '100%' } },
                      `列表里会显示成：${draft.displayName || '（未填别名）'} · ${draft.profession || '（未填职务）'}`,
                    )
                  : null,
                h(
                  'select',
                  { className: 'rdw-input', value: draft.scope, 'aria-label': '专家适用范围', onChange: (event) => setDraft({ ...draft, scope: event.target.value }) },
                  h('option', { value: 'local' }, '工作台本地（优先级最高）'),
                  h('option', { value: 'harness' }, 'DeepSeek Harness 通用（所有项目可用）'),
                  h('option', { value: 'project' }, '只放当前项目'),
                ),
                // 选完作用域立刻把「最终写进哪个目录」摊开写清楚：
                // 只放当前项目 = 跟着项目目录走，换项目/换工作区就看不到了；通用 = 所有项目都能选到。
                h(
                  'span',
                  { className: 'rdw-note', style: { flexBasis: '100%' } },
                  draft.scope === 'harness'
                    ? `所有项目都能用，写进：${live?.targets?.harness?.dir || '（取不到 DSH_HOME）'}`
                    : `只在这个项目里可见，写进：${live?.targets?.project?.dir || '（先选项目目录）'} · 离开这个项目（换工作区/换模块）就选不到它了`,
                ),
                draft.scope === 'project'
                  ? h(
                      'select',
                      { className: 'rdw-input', value: draft.convention, 'aria-label': '写到哪个约定目录', onChange: (event) => setDraft({ ...draft, convention: event.target.value }) },
                      h('option', { value: '.claude' }, '.claude/agents'),
                      h('option', { value: '.agents' }, '.agents/agents'),
                      h('option', { value: '.codex' }, '.codex/agents'),
                    )
                  : null,
              ),
              h(
                'div',
                { className: 'rdw-field' },
                h('span', null, '他擅长什么（AI 靠这句判断什么时候请他）'),
                h('input', { className: 'rdw-input', value: draft.description, placeholder: '负责后端需求理解、接口与表结构设计、代码实现与单测', 'aria-label': '专家描述', onChange: (event) => setDraft({ ...draft, description: event.target.value }) }),
              ),
              h(
                'div',
                { className: 'rdw-field' },
                h('span', null, '核心能力（一行一条）'),
                h('textarea', { className: 'rdw-textarea', rows: 3, value: draft.abilities, 'aria-label': '核心能力', onChange: (event) => setDraft({ ...draft, abilities: event.target.value }) }),
              ),
              h(
                'div',
                { className: 'rdw-field' },
                h('span', null, '工作流程（一行一步）'),
                h('textarea', { className: 'rdw-textarea', rows: 3, value: draft.flow, 'aria-label': '工作流程', onChange: (event) => setDraft({ ...draft, flow: event.target.value }) }),
              ),
              h(
                'div',
                { className: 'rdw-field' },
                h('span', null, '输出规范（一行一条）'),
                h('textarea', { className: 'rdw-textarea', rows: 2, value: draft.outputs, 'aria-label': '输出规范', onChange: (event) => setDraft({ ...draft, outputs: event.target.value }) }),
              ),
              h(
                'div',
                { className: 'rdw-field' },
                h('span', null, '注意事项 / 红线（一行一条）'),
                h('textarea', { className: 'rdw-textarea', rows: 2, value: draft.cautions, 'aria-label': '专家注意事项', onChange: (event) => setDraft({ ...draft, cautions: event.target.value }) }),
              ),
              h('div', { className: 'rdw-toolbar' }, h('button', { className: 'rdw-btn is-primary', onClick: createExpert }, '创建专家'), h('button', { className: 'rdw-btn', onClick: () => setTab('') }, '取消')),
            )
          : null,
        tab === 'team'
          ? h(
              'div',
              { className: 'rdw-card rdw-config' },
              h('div', { className: 'rdw-toolbar' }, h('strong', null, '新建专家团'), h('span', { className: 'rdw-note' }, '一个团长带几名专家，交付时按分工接力')),
              h(
                'div',
                { className: 'rdw-filterrow' },
                h('span', { className: 'rdw-note' }, '标识'),
                h('input', { className: 'rdw-input', value: teamDraft.id, placeholder: 'hr-delivery-team', 'aria-label': '专家团标识', onChange: (event) => setTeamDraft({ ...teamDraft, id: event.target.value }) }),
                h('span', { className: 'rdw-note' }, '名称'),
                h('input', { className: 'rdw-input', value: teamDraft.name, placeholder: 'HR 交付专家团', 'aria-label': '专家团名称', onChange: (event) => setTeamDraft({ ...teamDraft, name: event.target.value }) }),
                h('span', { className: 'rdw-note' }, '定位'),
                h('input', { className: 'rdw-input', value: teamDraft.profession, placeholder: '需求→架构→实现→评审一条龙', 'aria-label': '专家团定位', onChange: (event) => setTeamDraft({ ...teamDraft, profession: event.target.value }) }),
                h(
                  'select',
                  { className: 'rdw-input', value: teamDraft.scope, 'aria-label': '专家团适用范围', onChange: (event) => setTeamDraft({ ...teamDraft, scope: event.target.value }) },
                  h('option', { value: 'harness' }, '通用专家团'),
                  h('option', { value: 'project' }, '只放当前项目'),
                ),
              ),
              h('div', { className: 'rdw-field' }, h('span', null, '说明'), h('input', { className: 'rdw-input', value: teamDraft.description, 'aria-label': '专家团说明', onChange: (event) => setTeamDraft({ ...teamDraft, description: event.target.value }) })),
              h(
                'div',
                { className: 'rdw-field' },
                h('span', null, `选成员（已选 ${teamDraft.members.length} 人，第一位或点选团长）`),
                h(
                  'div',
                  { className: 'rdw-checks' },
                  ...experts.map((expert) => h('button', { key: expert.path, className: `rdw-btn${teamDraft.members.includes(expert.agentId) ? ' is-primary' : ''}`, onClick: () => toggleMember(expert.agentId) }, expertLabel(expert))),
                  experts.length ? null : h('span', { className: 'rdw-note' }, '还没有专家，先新建一位专家再来组团'),
                ),
              ),
              h(
                'div',
                { className: 'rdw-filterrow' },
                h('span', { className: 'rdw-note' }, '团长'),
                h(
                  'select',
                  { className: 'rdw-input', value: teamDraft.lead, 'aria-label': '团长', onChange: (event) => setTeamDraft({ ...teamDraft, lead: event.target.value }) },
                  h('option', { value: '' }, '默认第一位'),
                  ...teamDraft.members.map((member) => h('option', { key: member, value: member }, member)),
                ),
              ),
              h('div', { className: 'rdw-field' }, h('span', null, '协作流程（一行一步）'), h('textarea', { className: 'rdw-textarea', rows: 4, value: teamDraft.flow, 'aria-label': '协作流程', onChange: (event) => setTeamDraft({ ...teamDraft, flow: event.target.value }) })),
              teamFailure ? h('div', { className: 'rdw-error' }, teamFailure.message) : null,
              h('div', { className: 'rdw-toolbar' }, h('button', { className: 'rdw-btn is-primary', onClick: createTeam }, '创建专家团'), h('button', { className: 'rdw-btn', onClick: () => setTab('') }, '取消')),
            )
          : null,
        h(
          'div',
          { className: 'rdw-split' },
          h(
            'div',
            { className: 'rdw-col rdw-col-list' },
            h(
              'div',
              { className: 'rdw-scroll' },
              groups.map(([group, entries]) =>
                h(
                  'div',
                  { key: group, style: { marginBottom: 12 } },
                  h('div', { className: 'rdw-note', style: { marginBottom: 4 } }, `${group}（${entries.length}）`),
                  ...entries.map((expert) =>
                    h(
                      'button',
                      { key: expert.path, className: 'rdw-item', 'aria-current': settings.expert === `agent:${expert.agentId}` ? 'true' : 'false', style: { marginBottom: 6 }, onClick: () => open(expert) },
                      h('span', { className: 'rdw-item-title' }, expertLabel(expert)),
                      h('span', { className: 'rdw-note' }, expert.description),
                      // 来源标记：同名冲突时用户要能一眼看出「这条是从哪一层来的、盖掉了谁」
                      h('span', { className: 'rdw-chip', title: expert.path || '' }, expert.sourceLabel || expert.scope),
                      (expert.shadowed ?? []).length
                        ? h(
                            'span',
                            { className: 'rdw-note' },
                            `被覆盖：${(expert.shadowed ?? []).map((entry) => entry.label || entry.scope).join('、')}`,
                          )
                        : null,
                      (expert.alsoIn ?? []).length
                        ? h('span', { className: 'rdw-note' }, `同名还在：${(expert.alsoIn ?? []).join('、')}`)
                        : null,
                    ),
                  ),
                ),
              ),
              teams.length
                ? h(
                    'div',
                    null,
                    h('div', { className: 'rdw-note', style: { marginBottom: 4 } }, `专家团（${teams.length}）`),
                    ...teams.map((team) =>
                      h(
                        'button',
                        { key: team.id, className: 'rdw-item', 'aria-current': settings.expert === `team:${team.id}` ? 'true' : 'false', style: { marginBottom: 6 }, onClick: () => pick(`team:${team.id}`) },
                        h('span', { className: 'rdw-item-title' }, team.name),
                        h('span', { className: 'rdw-note' }, `${team.profession || ''}${team.profession ? ' · ' : ''}${team.members.length} 人：${team.members.join('、')}`),
                      ),
                    ),
                  )
                : null,
              experts.length || teams.length ? null : h('div', { className: 'rdw-empty' }, '还没有专家。点「＋ 新建专家」写一位（写进 agents/<id>.md，Claude/Codex/DSH 这些工具也能读到）。'),
            ),
          ),
          h(
            'div',
            { className: 'rdw-col rdw-col-detail' },
            h(
              'div',
              { className: 'rdw-scroll' },
              openFile ? h('div', null, h('div', { className: 'rdw-note', style: { marginBottom: 8 } }, openFile.path), h('pre', { className: 'rdw-pre' }, content)) : h('div', { className: 'rdw-empty' }, '点左边一位专家，这里看他的角色定义；点专家团名 = 直接选中它'),
            ),
          ),
        ),
      )
    }

    function SkillsModule({ state, reloadState, uiWorkspace }) {
      const [data, setData] = useState(null)
      const [failure, setFailure] = useState(null)
      const [openFile, setOpenFile] = useState(null)
      const [content, setContent] = useState('')
      const [loading, setLoading] = useState(false)
      const [scopeFilter, setScopeFilter] = useState('all')
      const [convFilter, setConvFilter] = useState('all')
      const [kindFilter, setKindFilter] = useState('all')
      const [query, setQuery] = useState('')
      const [creating, setCreating] = useState(false)
      const [draft, setDraft] = useState({ name: '', description: '', whenToUse: '', steps: '', notes: '', scope: 'harness' })
      const [createResult, setCreateResult] = useState(null)
      const [collapsedGroups, setCollapsedGroups] = useState([])
      // 兜底目录浏览器（宿主没有系统选择器时用；放末尾，别动前面的状态序号）
      const [dirPicker, setDirPicker] = useState(false)
      const settings = state?.settings ?? {}

      const load = useCallback(async () => {
        setLoading(true)
        setFailure(null)
        try {
          setData(await api('/skills'))
        } catch (error) {
          setFailure({ message: error.message })
        } finally {
          setLoading(false)
        }
      }, [])

      useEffect(() => {
        load()
      }, [load, settings.projectDir])

      const chooseDirectory = async () => {
        if (!uiWorkspace?.pickDirectory) {
          setDirPicker(true)
          return
        }
        const picked = await uiWorkspace.pickDirectory()
        if (!picked) return
        await api('/settings', { method: 'POST', body: JSON.stringify({ projectDir: picked }) })
        await reloadState()
      }

      const open = async (file) => {
        setOpenFile(file)
        setContent('读取中…')
        try {
          const result = await api(`/skill?path=${encodeURIComponent(file.path)}`)
          setContent(result.text ?? '')
        } catch (error) {
          setContent(`读取失败：${error.message}`)
        }
      }

      /** 范围 / 目录约定 / 类型 / 关键词，四层筛选，任意可叠加。 */
      const filtered = useMemo(() => {
        const keyword = query.trim().toLowerCase()
        return (data?.items ?? []).filter((item) => {
          if (scopeFilter !== 'all' && item.scope !== scopeFilter) return false
          if (convFilter !== 'all' && item.convention !== convFilter) return false
          if (kindFilter !== 'all' && item.kind !== kindFilter) return false
          if (!keyword) return true
          return `${item.name} ${item.description} ${item.group} ${item.dirName}`.toLowerCase().includes(keyword)
        })
      }, [data, scopeFilter, convFilter, kindFilter, query])

      const scopes = data?.summary ?? []
      const scopeCount = (scope) => scopes.find((entry) => entry.scope === scope)
      // 筛选项与显示名都由服务端下发（dsh/index.js 的 conventionFilterValues / CONVENTION_LABEL），
// 前端不再自己复算——那样测试就只能复制前端实现去「验」前端，一改就漂移。
      const conventions = useMemo(() => data?.conventions ?? [], [data])
      const conventionLabels = data?.conventionLabels ?? {}

      const groups = useMemo(() => {
        const map = new Map()
        for (const item of filtered) {
          if (!map.has(item.group)) map.set(item.group, [])
          map.get(item.group).push(item)
        }
        return [...map.entries()]
      }, [filtered])

      const isCollapsed = (group) => collapsedGroups.includes(group)
      const toggleGroup = (group) =>
        setCollapsedGroups((current) => (current.includes(group) ? current.filter((entry) => entry !== group) : [...current, group]))
      const allGroups = groups.map(([group]) => group)
      const allCollapsed = allGroups.length > 0 && allGroups.every((group) => collapsedGroups.includes(group))
      const setAllCollapsed = (collapse) => setCollapsedGroups(collapse ? allGroups : [])

      const showDocs = (kindFilter === 'all' || kindFilter === 'doc') && !!data?.docs?.length

      const submitSkill = async () => {
        setCreateResult({ pending: true })
        try {
          const result = await api('/skills/create', { method: 'POST', body: JSON.stringify(draft) })
          setCreateResult({ ok: true, message: `已创建「${result.name}」（${result.scope === 'project' ? '当前项目' : 'DeepSeek Harness 通用'}）：${result.path}` })
          await load()
          await open({ path: result.path, name: result.name })
        } catch (error) {
          setCreateResult({ ok: false, message: `${error.message}${error.payload?.path ? `（${error.payload.path}）` : ''}` })
        }
      }

      return h(
        'div',
        { className: 'rdw-body' },
        h(
          'div',
          { className: 'rdw-head' },
          h('h2', null, '技能与规范'),
          h('span', { className: 'rdw-count' }, loading ? '扫描中…' : `${filtered.length}/${data?.items?.length ?? 0} 个技能 · ${data?.docs?.length ?? 0} 份规范`),
          h('span', { className: 'rdw-grow' }),
          h('button', { className: 'rdw-btn', onClick: () => setCreating(!creating) }, creating ? '收起新建' : '＋ 新建技能'),
          h('button', { className: 'rdw-btn', onClick: chooseDirectory }, '选择项目目录'),
          h('button', { className: 'rdw-btn', onClick: load }, '重新扫描'),
        ),
        h(
          'div',
          { className: 'rdw-toolbar' },
          ...[
            { key: 'all', label: '全部' },
            { key: 'harness', label: 'DeepSeek Harness' },
            { key: 'global', label: '全局' },
            { key: 'project', label: '项目' },
            { key: 'custom', label: '自定义' },
          ].map((entry) => {
            const bucket = scopeCount(entry.key)
            const count = entry.key === 'all' ? data?.items?.length ?? 0 : (bucket?.skills ?? 0) + (bucket?.agents ?? 0)
            return h(
              'button',
              {
                key: entry.key,
                className: `rdw-btn${scopeFilter === entry.key ? ' is-primary' : ''}`,
                onClick: () => setScopeFilter(entry.key),
              },
              `${entry.label}（${count}）`,
            )
          }),
          h(
            'select',
            { className: 'rdw-input', value: convFilter, onChange: (event) => setConvFilter(event.target.value), 'aria-label': '按目录约定筛选' },
            h('option', { value: 'all' }, '所有目录约定'),
            // 显示人话，value 仍用 convention 原值（筛选逻辑按原值比）
            ...conventions.map((convention) => h('option', { key: convention, value: convention }, conventionLabels[convention] ?? convention)),
          ),
          h(
            'select',
            { className: 'rdw-input', value: kindFilter, onChange: (event) => setKindFilter(event.target.value), 'aria-label': '按类型筛选' },
            h('option', { value: 'all' }, '技能 + 角色'),
            h('option', { value: 'skill' }, '只看技能'),
            h('option', { value: 'agent' }, '只看角色/规范'),
            h('option', { value: 'doc' }, '只看项目规范文档'),
          ),
          h('input', {
            className: 'rdw-input',
            placeholder: '搜技能名 / 描述',
            value: query,
            'aria-label': '搜索技能',
            onChange: (event) => setQuery(event.target.value),
          }),
          h('button', { className: 'rdw-btn', onClick: () => setAllCollapsed(!allCollapsed), title: '把所有来源分组一起收起或展开' }, allCollapsed ? '全部展开' : '全部收起'),
        ),
        creating
          ? h(
              'div',
              { className: 'rdw-card rdw-config' },
              h(
                'div',
                { className: 'rdw-toolbar' },
                h('strong', null, '新建技能'),
                h('span', { className: 'rdw-note' }, draft.scope === 'harness' ? `写入 DeepSeek Harness 通用技能目录：${data?.harnessSkillDir || '（取不到 DSH_HOME）'}` : '写入当前项目的 .claude/skills'),
              ),
              h(
                'div',
                { className: 'rdw-filterrow' },
                h('span', { className: 'rdw-note' }, '技能名称（小写字母 / 数字 / 连字符）'),
                h('input', { className: 'rdw-input', value: draft.name, placeholder: 'java-code-review', 'aria-label': '技能名称', onChange: (event) => setDraft({ ...draft, name: event.target.value }) }),
                h(
                  'select',
                  { className: 'rdw-input', value: draft.scope, 'aria-label': '技能适用范围', onChange: (event) => setDraft({ ...draft, scope: event.target.value }) },
                  h('option', { value: 'local' }, '工作台本地（优先级最高）'),
                  h('option', { value: 'harness' }, 'DeepSeek Harness 通用（所有项目可用）'),
                  h('option', { value: 'project' }, '只放当前项目'),
                ),
              ),
              h(
                'div',
                { className: 'rdw-field' },
                h('span', null, '一句话描述（AI 靠它决定什么时候用）'),
                h('input', { className: 'rdw-input', value: draft.description, placeholder: '评审 Java 代码改动，先看 diff 再看测试', 'aria-label': '技能描述', onChange: (event) => setDraft({ ...draft, description: event.target.value }) }),
              ),
              h(
                'div',
                { className: 'rdw-field' },
                h('span', null, '什么时候用（可空，默认用上面的描述）'),
                h('textarea', { className: 'rdw-textarea', rows: 2, value: draft.whenToUse, 'aria-label': '使用场景', onChange: (event) => setDraft({ ...draft, whenToUse: event.target.value }) }),
              ),
              h(
                'div',
                { className: 'rdw-field' },
                h('span', null, '怎么做（一行一步）'),
                h('textarea', { className: 'rdw-textarea', rows: 4, value: draft.steps, 'aria-label': '步骤', onChange: (event) => setDraft({ ...draft, steps: event.target.value }) }),
              ),
              h(
                'div',
                { className: 'rdw-field' },
                h('span', null, '注意 / 红线（一行一条）'),
                h('textarea', { className: 'rdw-textarea', rows: 3, value: draft.notes, 'aria-label': '注意事项', onChange: (event) => setDraft({ ...draft, notes: event.target.value }) }),
              ),
              h(
                'div',
                { className: 'rdw-toolbar' },
                h('button', { className: 'rdw-btn is-primary', onClick: submitSkill }, createResult?.pending ? '创建中…' : '创建技能'),
                h('button', { className: 'rdw-btn', onClick: () => setCreating(false) }, '取消'),
                createResult?.message ? h('span', { className: createResult.ok ? 'rdw-note' : 'rdw-error' }, createResult.message) : null,
              ),
            )
          : null,
        h(
          'div',
          { className: 'rdw-split' },
          h(
            'div',
            { className: 'rdw-col rdw-col-list' },
            h(
              'div',
              { className: 'rdw-scroll' },
              h(
                'div',
                { className: 'rdw-note', style: { marginBottom: 8 } },
                `来源：DeepSeek Harness 通用 + 全局（用户级）+ 项目（${settings.projectDir || '未选择项目'}）`,
              ),
              failure ? h('div', { className: 'rdw-error' }, failure.message) : null,
              h(
                'div',
                { className: 'rdw-checks', style: { marginBottom: 8 } },
                ...(data?.roots ?? []).map((root) =>
                  h(
                    'span',
                    { key: root.path, className: `rdw-chip${root.exists ? ' ok' : ''}`, title: root.path },
                    `${root.exists ? '✓' : '×'} ${root.label}${root.scope === 'harness' ? '' : ''}`,
                  ),
                ),
              ),
              groups.map(([group, entries]) =>
                h(
                  'div',
                  { key: group, style: { marginBottom: 12 } },
                  h(
                    'button',
                    {
                      className: `rdw-group${isCollapsed(group) ? ' is-collapsed' : ''}`,
                      'aria-expanded': isCollapsed(group) ? 'false' : 'true',
                      title: isCollapsed(group) ? '展开这一组' : '收起这一组',
                      onClick: () => toggleGroup(group),
                    },
                    h('span', { className: 'rdw-group-caret', 'aria-hidden': 'true' }, isCollapsed(group) ? '▸' : '▾'),
                    h('span', { className: 'rdw-group-title' }, group),
                    h('span', { className: 'rdw-group-count' }, `${entries.length}`),
                  ),
                  isCollapsed(group)
                    ? null
                    : entries.map((entry) =>
                        h(
                          'button',
                          {
                            key: entry.id,
                            className: 'rdw-item',
                            'aria-current': openFile?.path === entry.path ? 'true' : 'false',
                            onClick: () => open(entry),
                            style: { marginBottom: 6 },
                          },
                          h('span', { className: 'rdw-item-title' }, entry.name),
                          entry.description ? h('span', { className: 'rdw-note' }, entry.description) : null,
                        ),
                      ),
                ),
              ),
              showDocs
                ? h(
                    'div',
                    null,
                    h('div', { className: 'rdw-note', style: { marginBottom: 4 } }, '开发规范'),
                    ...data.docs.map((doc) =>
                      h(
                        'button',
                        { key: doc.id, className: 'rdw-item', 'aria-current': openFile?.path === doc.path ? 'true' : 'false', onClick: () => open(doc), style: { marginBottom: 6 } },
                        h('span', { className: 'rdw-item-title' }, doc.name),
                      ),
                    ),
                  )
                : null,
              !loading && !filtered.length && !showDocs
                ? h('div', { className: 'rdw-empty' }, '这个筛选下没有技能。换个范围，或点「＋ 新建技能」给自己攒一个。')
                : null,
            ),
          ),
          h(
            'div',
            { className: 'rdw-col rdw-col-detail' },
            h(
              'div',
              { className: 'rdw-scroll' },
              openFile ? h('div', null, h('div', { className: 'rdw-note', style: { marginBottom: 8 } }, openFile.path), h('pre', { className: 'rdw-pre' }, content)) : h('div', { className: 'rdw-empty' }, '从左边选一个技能或规范文档，这里显示正文'),
            ),
          ),
        ),
        dirPicker
          ? h(DirectoryPickerDialog, {
              initialPath: String(settings.projectDir ?? ''),
              onPick: async (dir) => {
                setDirPicker(false)
                await api('/settings', { method: 'POST', body: JSON.stringify({ projectDir: dir }) })
                await reloadState()
              },
              onClose: () => setDirPicker(false),
            })
          : null,
      )
    }

    /* --------------------------------------------------------------- 外壳 */

    const DEFAULT_TABLE_SLICE = {
      filters: [],
      groupField: '状态',
      cardSummaryField: '',
      listFields: [],
      moduleOrder: [],
      hiddenModules: [],
      collapsedModules: [],
      writeBackOnDrag: false,
    }

    /** 单张表的配置 = 旧版全局兜底 + 该表自己的切片。 */
    function sliceForTable(view, tableKey) {
      const legacy = {
        filters: view?.filters ?? [],
        groupField: view?.groupField || '状态',
        cardSummaryField: view?.cardSummaryField ?? '',
        listFields: view?.listFields ?? [],
        moduleOrder: view?.moduleOrder ?? [],
        hiddenModules: view?.hiddenModules ?? [],
        collapsedModules: view?.collapsedModules ?? [],
        writeBackOnDrag: Boolean(view?.writeBackOnDrag),
      }
      return { ...DEFAULT_TABLE_SLICE, ...legacy, ...(view?.tables?.[tableKey] ?? {}) }
    }

    const VIEW_LABEL = { list: '汇总清单', board: '卡片看板', progress: '进度' }

    /**
     * 标准模块模板：一套「视图 + 分组 + 列」的预设，绑定某一类表（开发需求 / 开发任务）。
     * 模板只是起点 —— 按模板新增后照样能改名、换视图、调列，所以「标准」不会锁死使用者。
     */
    const MODULE_TEMPLATES = [
      {
        id: 'requirement',
        name: '开发需求',
        tableKind: 'requirement',
        view: 'list',
        groupField: '状态',
        listFields: ['需求标题', '状态', '优先级', '负责人', '期望完成时间'],
        cardFields: ['状态', '负责人', '优先级', '期望完成时间'],
        // 同一列在很多表里叫法不同：别名按「先出现的先用」认，模板的标准列名排第一（表里真有就优先用它）。
        // 认不到就跳过这一列，宁可在设置里手动补，也不摊出一排空列。
        aliases: {
          需求标题: ['页面', '需求名称', '标题', '需求', '名称'],
          负责人: ['开发顾问', '实施顾问', '处理人', '指派', '开发人'],
          期望完成时间: ['开发|配置计划结束时间×', '开发|配置计划结束时间', '计划结束时间', '期望完成', '截止时间', '计划完成时间'],
          优先级: ['需求优先级'],
          状态: ['需求状态', '进度'],
        },
        note: '需求池：按状态分组看汇总清单，列取标题 / 状态 / 优先级 / 负责人 / 期望完成时间（表里列名不同就自动认，比如「页面 / 开发顾问 / 计划结束时间」）。',
      },
      {
        id: 'task',
        name: '开发任务',
        tableKind: 'task',
        view: 'board',
        groupField: '状态',
        listFields: ['任务标题', '状态', '优先级', '负责人', '任务类型', '预估工时'],
        cardFields: ['状态', '负责人', '优先级', '预估工时'],
        aliases: {
          任务标题: ['任务名称', '标题', '名称', '任务'],
          负责人: ['指派', '处理人', '开发人', '执行人'],
          预估工时: ['工时', '预计工时', '预估人天', '人天', '工作量'],
          任务类型: ['类型', '任务分类'],
        },
        note: '任务表：按状态分组看卡片看板，卡片给负责人 / 优先级 / 预估工时。',
      },
    ]

    function moduleTemplate(id) {
      return MODULE_TEMPLATES.find((template) => template.id === id) ?? null
    }

    function templateForTableKind(kind) {
      return MODULE_TEMPLATES.find((template) => template.tableKind === kind) ?? null
    }

    /** 这个模板能落到哪些表上（开发需求模板只认 requirement 表，开发任务只认 task 表）。 */
    function templateTables(template, tables) {
      return (tables ?? []).filter((table) => table && table.kind === template?.tableKind)
    }

    /** 模板新增时的默认模块名：开发需求 · <来源名>。 */
    function templateTitle(template, table) {
      const suffix = table?.sourceName || table?.label || ''
      return suffix ? `${template.name} · ${suffix}` : template.name
    }

    /**
     * 模板里的一个标准列，在这张表里实际叫哪一列：
     *   1. 表里本来就叫这个名 -> 用它本人；
     *   2. 否则按模板的别名顺序找（先出现的先用），找到就用它；
     *   3. 别名后面被加了标记（表里常见的「上线批次×」「开发顾问×」）也算；
     *   4. 都没有 -> 返回空，调用方据此跳过这一列。
     */
    function templateColumn(template, name, known) {
      const names = Array.isArray(known) ? known.filter(Boolean) : []
      if (names.includes(name)) return name
      const marked = (target) => {
        if (!target || !/[×✕*＊※]$/u.test(target)) return ''
        const head = target.slice(0, -1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        return names.find((entry) => new RegExp(`^${head}[×✕*＊※]$`, 'u').test(entry)) ?? ''
      }
      for (const alias of template?.aliases?.[name] ?? []) {
        if (names.includes(alias)) return alias
        const variant = marked(alias)
        if (variant) return variant
      }
      return marked(name)
    }

    /**
     * 模板落到某张表的配置切片。列只保留这张表真的有的字段 ——
     * 字段读不到（没连 lark-cli / 没缓存）时给空数组，让列表回到「自动列」，宁可不预设也别摊一排空列。
     * 列名按别名认（见 templateColumn），认到的就是这张表里的真实列名，所以写进去就能直接显示。
     */
    function templateSlice(template, fieldNames) {
      const known = Array.isArray(fieldNames) ? fieldNames.filter(Boolean) : []
      const keep = (names) => (known.length ? [...new Set(names.map((name) => templateColumn(template, name, known)).filter(Boolean))] : [])
      return {
        groupField: templateColumn(template, template.groupField, known) || template.groupField,
        listFields: keep(template.listFields),
        cardFields: keep(template.cardFields),
      }
    }

    /** 默认模块 = 项目里配到的每张表各一个「汇总清单」模块；表能对上标准模板的，顺手记下模板来源。 */
    /**
     * 当前这份「模块列表」该怎么算：
     *  - 用户从没动过模块（view.modules 是 undefined）→ 用表格生成默认模块，开箱有东西看
     *  - 用户动过（哪怕是删空成 []）→ 就按他说的来，**不能**再回退成默认
     *
     * 以前的判定是 `view.modules.length ? view.modules : defaultModules(tables)`，
     * 空数组会被当成「没配置」而重新生成一遍 —— 于是删掉的模块下次又冒出来。
     */
    function resolveModules(view, tables) {
      if (Array.isArray(view?.modules)) return view.modules
      return defaultModules(tables)
    }
    function defaultModules(tables) {
      return (tables ?? []).map((table, index) => {
        const template = templateForTableKind(table?.kind)
        return {
          key: `${table.key}#${index}`,
          tableKey: table.key,
          title: table.label,
          view: 'list',
          ...(template ? { template: template.id } : {}),
        }
      })
    }

    /**
     * 模板模块的引导页：新装工作台自带的「开发需求-模板」、以及按模板新增但还没选表的模块，
     * 都落在这里。它不读表（也没有表可读），只把「要先配什么」摆清楚，并把两个设置入口直给。
     */
    function ModuleSetupView({ moduleTitle, onOpenWorkspace, onOpenSource, onClose, onAddModule }) {
      return h(
        'div',
        { className: 'rdw-body' },
        h(
          'div',
          { className: 'rdw-head' },
          h('h2', null, moduleTitle || '开发需求-模板'),
          h('span', { className: 'rdw-count' }, '还没绑定需求表'),
          h('span', { className: 'rdw-grow' }),
          onClose ? h('button', { className: 'rdw-btn', onClick: onClose }, '返回') : null,
        ),
        h(
          'div',
          { className: 'rdw-scroll' },
          h(
            'div',
            { className: 'rdw-card' },
            h('h3', null, '先把这个模块配上'),
            h('div', { className: 'rdw-note', style: { marginBottom: 8 } },
              '这是新装工作台自带的模板模块：左侧不会空着，你先照着它把一个需求模块配起来就行。它自己不带飞书表，「项目目录 / 需求表链接 / 字段映射」都要你填。'),
            h('div', { className: 'rdw-note' }, '① 选这个模块的项目目录（不填就跟全局项目目录走）'),
            h('div', { className: 'rdw-note' }, '② 贴这个模块要读的多维表格链接（含 ?table=tbl…）'),
            h('div', { className: 'rdw-note' }, '③ 需要的话再填标题 / 原始需求的字段名，不填按列名自动认'),
            h(
              'div',
              { className: 'rdw-toolbar', style: { marginTop: 12 } },
              h('button', { className: 'rdw-btn', onClick: () => { if (typeof onOpenWorkspace === 'function') onOpenWorkspace() } }, '① 设置项目目录'),
              h('button', { className: 'rdw-btn primary', onClick: () => { if (typeof onOpenSource === 'function') onOpenSource() } }, '② 设置需求表链接'),
            ),
            h('div', { className: 'rdw-note', style: { marginTop: 10 } },
              '配好「需求表链接」后这个模块就变成一个正常的需求清单。想再开一个同样的模块，点左侧「＋ 添加模块 → 按模板新增」即可；也能在模块名旁点 ✎ 改名。'),
          ),
          h(
            'div',
            { className: 'rdw-card', style: { marginTop: 12 } },
            h('h3', null, '也可以直接添加更多模块'),
            h('div', { className: 'rdw-note' }, '「添加模块」里有标准模板（开发需求 / 开发任务）。现在还没有认到飞书表也能先按模板建出来，之后再一个个配表。'),
            h('div', { className: 'rdw-toolbar', style: { marginTop: 8 } },
              h('button', { className: 'rdw-btn', onClick: () => { if (typeof onAddModule === 'function') onAddModule() } }, '＋ 添加模块'),
            ),
          ),
        ),
      )
    }

    /**
     * 添加/管理模块：
     *  1. 标准模块模板（开发需求 / 开发任务）：选模板 + 选表，一键新增一套带视图/分组/列的预设；
     *  2. 按表自定义：选一张表 + 一种视图（老路，想从空白开始就用这个）；
     *  3. 已有模块：换视图、套用模板配置、改名、删除。
     */
    function ModuleDialog({ tables, modules, onAdd, onAddTemplate, onApplyTemplate, onChangeView, onRemove, onClose }) {
      // 每个模板各自记「选了哪张表」，多张同类型表时才需要选。
      const [templatePick, setTemplatePick] = useState({})
      const templateRows = MODULE_TEMPLATES.map((template) => {
        const matched = templateTables(template, tables)
        const chosen = matched.find((table) => table.key === templatePick?.[template.id]) ?? matched[0] ?? null
        return { template, matched, chosen }
      })
      return h(
        'div',
        { className: 'rdw-card rdw-config' },
        h(
          'div',
          { className: 'rdw-toolbar' },
          h('strong', null, '添加模块'),
          h('span', { className: 'rdw-note' }, '每张表可以开多个模块（比如同一张表既有清单也有看板）'),
          h('span', { className: 'rdw-grow' }),
          h('button', { className: 'rdw-btn', onClick: onClose }, '收起'),
        ),
        (tables ?? []).length
          ? null
          : h('div', { className: 'rdw-note' }, '还没认到飞书表：先在「设置」里选项目目录（项目里已有 .requirement-sources.json / .dev-task-sources.json 就能自动认出）。'),

        h('div', { className: 'rdw-toolbar', style: { marginTop: 12 } }, h('strong', null, '标准模块模板')),
        h(
          'div',
          { className: 'rdw-note', style: { marginBottom: 6 } },
          '按模板新增会带上一套视图 / 分组 / 列的预设，新增后照样能改名、换视图、调列。同一张表的列与分组是共用的，套用模板会覆盖它。',
        ),
        ...templateRows.map(({ template, matched, chosen }) =>
          h(
            'div',
            { key: template.id, className: 'rdw-filterrow' },
            h('strong', null, template.name),
            h(Chip, { tone: 'ok' }, '标准模板'),
            h(Chip, null, VIEW_LABEL[template.view] ?? template.view),
            h('span', { className: 'rdw-note', style: { flex: '1 1 220px', minWidth: 0 } }, template.note),
            matched.length > 1
              ? h(
                  'select',
                  {
                    className: 'rdw-input',
                    style: { maxWidth: 200 },
                    'aria-label': `${template.name}模板：选一张表`,
                    value: chosen?.key ?? '',
                    onChange: (event) => setTemplatePick({ ...(templatePick ?? {}), [template.id]: event.target.value }),
                  },
                  ...matched.map((table) => h('option', { key: table.key, value: table.key }, table.label)),
                )
              : h('span', { className: 'rdw-note' }, chosen ? chosen.label : `还没认到「${template.name}」表`),
            h(
              'button',
              {
                className: 'rdw-btn',
                title: chosen
                  ? `按「${template.name}」模板新增模块`
                  : `还没认到「${template.name}」表：先按模板建一个空模块，配好表就能用`,
                onClick: () => {
                  if (typeof onAddTemplate === 'function') onAddTemplate(template, chosen)
                },
              },
              chosen ? '＋ 按模板新增' : '＋ 按模板新增（先不选表）',
            ),
          ),
        ),

        h('div', { className: 'rdw-toolbar', style: { marginTop: 12 } }, h('strong', null, '按表自定义')),
        h('div', { className: 'rdw-note', style: { marginBottom: 6 } }, '不套模板，直接从某张表开一个空模块，再自己调视图和列。'),
        ...(tables ?? []).map((table) =>
          h(
            'div',
            { key: table.key, className: 'rdw-filterrow' },
            h('strong', null, table.label),
            table.tableName ? h(Chip, null, table.tableName) : null,
            h('span', { className: 'rdw-grow' }),
            ...['list', 'board', 'progress'].map((view) =>
              h('button', { key: view, className: 'rdw-btn', onClick: () => onAdd(table, view) }, `＋ ${VIEW_LABEL[view]}`),
            ),
          ),
        ),

        h('div', { className: 'rdw-toolbar', style: { marginTop: 12 } }, h('strong', null, `已有模块（${(modules ?? []).length}）`)),
        h('div', { className: 'rdw-note', style: { marginBottom: 6 } }, '改模块名称：点左侧模块旁的 ✎，或直接双击模块名；回车保存、Esc 取消。侧边栏宽度拖右边缘即可调整（双击拖拽条恢复默认）。'),
        ...(modules ?? []).map((module) =>
          h(
            'div',
            { key: module.key, className: 'rdw-filterrow' },
            h('span', null, module.title),
            h(Chip, null, VIEW_LABEL[module.view] ?? module.view),
            module.template ? h(Chip, { tone: 'ok' }, `模板：${moduleTemplate(module.template)?.name ?? module.template}`) : null,
            h('span', { className: 'rdw-note' }, module.tableKey),
            h('span', { className: 'rdw-grow' }),
            h(
              'select',
              {
                className: 'rdw-input',
                style: { maxWidth: 120 },
                'aria-label': `换视图：${module.title}`,
                value: module.view ?? 'list',
                onChange: (event) => {
                  if (typeof onChangeView === 'function') onChangeView(module.key, event.target.value)
                },
              },
              ...['list', 'board', 'progress'].map((view) => h('option', { key: view, value: view }, VIEW_LABEL[view])),
            ),
            h(
              'button',
              {
                className: 'rdw-btn',
                title: '把模板预设的列与分组套到这张表上（视图与名称保持你现在选的）',
                onClick: () => {
                  if (typeof onApplyTemplate === 'function') onApplyTemplate(module)
                },
              },
              module.template ? '套用模板配置' : '设为标准模块',
            ),
            h('button', { className: 'rdw-btn', onClick: () => onRemove(module.key) }, '删除'),
          ),
        ),
      )
    }

    /* --------------------------------------------- 飞书文档（取文档信息） */

    /**
     * 飞书文档模块：贴一条文档链接（/docx/ 或 /wiki/），工作台调本机 lark-cli 把正文拉下来，
     * 存进工作台数据目录，之后随时回看、整段复制，或直接送进当前对话让 AI 读。
     * 不保存任何飞书凭证；拉不到就原样显示 lark-cli 的报错和实际执行的命令。
     */
    function DocsModule({ service }) {
      const [input, setInput] = useState('')
      const [busy, setBusy] = useState(false)
      const [failure, setFailure] = useState(null)
      const [items, setItems] = useState([])
      const [activeId, setActiveId] = useState('')
      const [item, setItem] = useState(null)
      const [content, setContent] = useState('')
      const [toast, setToast] = useState('')

      const load = useCallback(async () => {
        try {
          const result = await api('/docs')
          setItems(result.items ?? [])
        } catch (error) {
          setFailure({ message: error.message })
        }
      }, [])

      useEffect(() => {
        load()
      }, [load])

      const open = useCallback(async (id) => {
        if (!id) return
        setActiveId(id)
        setToast('')
        setContent('读取中…')
        try {
          const result = await api(`/doc?id=${encodeURIComponent(id)}`)
          setItem(result.item ?? null)
          setContent(result.text ?? '')
        } catch (error) {
          setItem(null)
          setContent(`读取失败：${error.message}`)
        }
      }, [])

      const pull = async () => {
        const text = String(input ?? '').trim()
        if (!text) {
          setFailure({ message: '先粘贴飞书文档链接（/docx/ 或 /wiki/），也可以直接给文档 token' })
          return
        }
        setBusy(true)
        setFailure(null)
        setToast('')
        try {
          const result = await api('/doc/fetch', { method: 'POST', body: JSON.stringify({ input: text, scope: 'full' }) })
          setItems(result.items ?? [])
          setActiveId(result.item?.id ?? '')
          setItem(result.item ?? null)
          setContent(result.text ?? '')
          setInput('')
          setToast(`已拉取「${result.item?.title || result.item?.id}」（${result.chars ?? 0} 字，文档版本 ${result.revision ?? '?'}）`)
        } catch (error) {
          setFailure({
            message: error.message,
            detail: error.payload?.detail,
            hint: error.payload?.hint,
            command: error.payload?.command,
          })
        } finally {
          setBusy(false)
        }
      }

      const remove = async (id) => {
        try {
          const result = await api('/doc/remove', { method: 'POST', body: JSON.stringify({ id }) })
          setItems(result.items ?? [])
          if (activeId === id) {
            setActiveId('')
            setItem(null)
            setContent('')
          }
          setToast('已从工作台清单里移除（飞书上的原文档不受影响）')
        } catch (error) {
          setToast(`移除失败：${error.message}`)
        }
      }

      const copyBody = async () => {
        if (!content) return
        try {
          await navigator.clipboard.writeText(content)
          setToast('已复制文档正文')
        } catch {
          setToast('剪贴板不可用，复制失败')
        }
      }

      const sendBody = async () => {
        if (!content) return
        const head = `请先读这份飞书文档，再按它来处理我接下来的要求。\n文档标题：${item?.title || activeId}\n文档链接：${item?.url || '（工作台里拉取的正文）'}\n\n`
        const capped = content.length > 8000 ? `${content.slice(0, 8000)}\n\n…（以上为节选，全文在「AI Native 工作台 · 飞书文档」里）` : content
        const session = await api('/composer/session').catch(() => ({}))
        const sent = await promptCurrentSession(service?.sessions, session?.sessionId, `${head}${capped}`)
        if (sent.ok) {
          setToast('已把文档送进当前对话')
          return
        }
        try {
          await navigator.clipboard.writeText(`${head}${capped}`)
          setToast(`${sent.reason}；已改为复制文档内容`)
        } catch {
          setToast(sent.reason)
        }
      }

      return h(
        'div',
        { className: 'rdw-body' },
        h(
          'div',
          { className: 'rdw-head' },
          h('h2', null, '飞书文档'),
          h('span', { className: 'rdw-count' }, `已拉取 ${items.length} 篇`),
          h('span', { className: 'rdw-grow' }),
          h('button', { className: 'rdw-btn', onClick: load }, '刷新清单'),
        ),
        h(
          'div',
          { className: 'rdw-scroll' },
          h(
            'div',
            { className: 'rdw-card' },
            h(
              'div',
              { className: 'rdw-toolbar' },
              h('strong', null, '拉取一篇文档'),
              h('span', { className: 'rdw-grow' }),
              h('span', { className: 'rdw-note' }, '走本机已登录的 lark-cli，不保存任何飞书凭证'),
            ),
            h(
              'div',
              { className: 'rdw-picker' },
              h('input', {
                className: 'rdw-input',
                style: { flex: '1 1 260px', width: 'auto' },
                placeholder: '粘贴飞书文档链接，例如 https://xxx.feishu.cn/docx/XXXXXXXX',
                'aria-label': '飞书文档链接',
                value: input,
                spellCheck: false,
                onChange: (event) => setInput(event.target.value),
                onKeyDown: (event) => {
                  if (event.key === 'Enter') pull()
                },
              }),
              h('button', { className: 'rdw-btn primary', disabled: busy, onClick: pull }, busy ? '拉取中…' : '拉取文档'),
            ),
            h('div', { className: 'rdw-note', style: { marginTop: 6 } }, '只读取正文；不会改动飞书上的文档，也不会把文档发给外部。'),
          ),
          toast ? h('div', { className: 'rdw-note', style: { marginTop: 8 } }, toast) : null,
          failure
            ? h(
                'div',
                { className: 'rdw-error', style: { marginTop: 8 } },
                `${failure.message}`,
                failure.detail ? h('div', { className: 'rdw-note', style: { marginTop: 4 } }, String(failure.detail).slice(0, 500)) : null,
                failure.hint ? h('div', { className: 'rdw-note', style: { marginTop: 4 } }, String(failure.hint).slice(0, 400)) : null,
                failure.command ? h('div', { className: 'rdw-note', style: { marginTop: 4 } }, `实际命令：${failure.command}`) : null,
              )
            : null,
          items.length
            ? h(
                'div',
                { className: 'rdw-split', style: { marginTop: 10, minHeight: 260 } },
                h(
                  'div',
                  { className: 'rdw-col rdw-col-list', style: { '--rdw-list-w': '38%' } },
                  h('div', { className: 'rdw-scroll' }, ...items.map((entry) =>
                    h(
                      'div',
                      { key: entry.id, className: 'rdw-item', 'aria-current': entry.id === activeId ? 'true' : 'false' },
                      h('button', { className: 'rdw-link', style: { textAlign: 'left' }, onClick: () => open(entry.id) }, entry.title || entry.id),
                      h(
                        'div',
                        { className: 'rdw-meta' },
                        h(Chip, null, `${entry.chars ?? 0} 字`),
                        entry.kind ? h(Chip, null, `/${entry.kind}/`) : null,
                        h('span', { className: 'rdw-note' }, entry.addedAt ? formatTime(entry.addedAt) : ''),
                      ),
                      h('div', { className: 'rdw-meta' }, h('button', { className: 'rdw-btn', onClick: () => remove(entry.id) }, '移除')),
                    ),
                  )),
                ),
                h(
                  'div',
                  { className: 'rdw-col rdw-col-detail' },
                  h(
                    'div',
                    { className: 'rdw-toolbar', style: { padding: '8px 12px' } },
                    h('strong', null, item?.title || '文档正文'),
                    h('span', { className: 'rdw-grow' }),
                    h('button', { className: 'rdw-btn', disabled: !content, onClick: copyBody }, '复制正文'),
                    h('button', { className: 'rdw-btn', disabled: !content, onClick: sendBody }, '送进对话'),
                  ),
                  h('div', { className: 'rdw-scroll' }, h('pre', { className: 'rdw-docbody' }, content || '点左边一篇文档看正文')),
                ),
              )
            : h('div', { className: 'rdw-empty', style: { marginTop: 10 } }, '还没拉取过文档。贴一条飞书文档链接，拉下来的正文会存在工作台数据目录里，随时回看。'),
        ),
      )
    }

    /* --------------------------------------- AI 全流程（专家团流水线） */

    const FLOW_STAGE_NAME = { analyze: '需求分析', develop: '代码开发', review: '代码评审', qa: 'QA 测试' }
    const FLOW_STATUS_LABEL = {
      pending: '待开始',
      running: '进行中',
      done: '已完成',
      done_unverified: '已完成 · 无凭据',
      blocked: '受阻',
    }
    const FLOW_STATUS_TONE = { pending: '', running: 'warn', done: 'ok', done_unverified: 'warn', blocked: 'err' }
    /** 这四个是人点得出去的状态；done_unverified 只能由「无凭据标完成」产生，不列进按钮里。 */
    const FLOW_STATUS_ORDER = ['pending', 'running', 'done', 'blocked']
    /** 凭据种类。服务端 /flows 也会下发一份，这里的内置值用于首屏渲染。 */
    const EVIDENCE_KIND_LABEL = { command: '命令', files: '文件', test: '测试', url: '链接', spec: '规格' }
    const EVIDENCE_KIND_ORDER = ['command', 'files', 'test', 'url', 'spec']
    const EVIDENCE_HINT = {
      command: '跑了什么命令，输出是什么',
      files: '改了哪些文件（git diff --stat）',
      test: '用例数 / 通过失败条数',
      url: 'PR / CI 链接',
      spec: '项目里 skill 产出的 spec 路径',
    }

    /** 每个阶段该产出什么：写清楚，AI 才不会一步跨到最后。 */
    const FLOW_STAGE_BRIEF = {
      analyze: ['读任务与原始需求，产出可开发的需求说明：范围、边界、验收标准、拆分建议。', '不确定的地方列成待确认清单，不要自己拍板。'],
      develop: ['按需求说明改代码，前后端都改到位，写完自己跑验证命令并给出结果。', '只改与本任务相关的文件，不顺手重构无关代码。'],
      review: ['按项目规范评审这次改动：正确性、边界、兼容、可维护性、测试覆盖。', '只给结论和必须改的问题清单；有阻断项就明确写「不通过」。'],
      qa: ['按验收标准设计并执行测试，给出用例、实际结果、未覆盖项。', '回归通过才给「通过」；发现缺陷写清可复现步骤。'],
    }

    function flowStageBrief(stageId) {
      return FLOW_STAGE_BRIEF[stageId] ?? ['按这个阶段的目标完成本阶段工作，并给出证据。']
    }

    /** 凭据在指令里的一句话呈现：spec 要带上路径，下一阶段才能直接读到那份文档。 */
    function evidenceBrief(entry) {
      const summary = String(entry?.summary ?? '').trim()
      if (!summary) return ''
      const ref = String(entry?.ref ?? '').trim()
      return entry?.kind === 'spec' && ref ? `${summary}（路径：${ref}）` : summary
    }

    function isStageDoneOf(stage) {
      return stage?.status === 'done' || stage?.status === 'done_unverified'
    }

    function flowPercentOf(flow) {
      const stages = flow?.stages ?? []
      if (!stages.length) return 0
      return Math.round((stages.filter(isStageDoneOf).length / stages.length) * 100)
    }

    /** 台账口径：这条流水线有几条凭据、几个阶段是「无凭据完成」的。 */
    function flowEvidenceOf(flow) {
      const stages = flow?.stages ?? []
      const evidence = stages.reduce((sum, stage) => sum + (stage.evidence?.length ?? 0), 0)
      const unverified = stages.filter((stage) => stage.status === 'done_unverified').length
      return { evidence, unverified }
    }

    /**
     * 某个阶段的开工指令：带上专家/专家团的角色设定、任务信息、前面几个阶段的结论，
     * 以及本阶段必须给出的证据 —— 一次只推进一步，避免 AI 一口气跑完却什么都没留证。
     */
    function stageInstruction({ flow, stage, settings, pick, skills }) {
      const name = FLOW_STAGE_NAME[stage.id] ?? stage.id
      const index = (flow?.stages ?? []).findIndex((entry) => entry.id === stage.id)
      // 团队执行：阶段指令必须以 /agent-teams 起头（斜杠命令只在整条消息最前面才认）；
      // 同一会话里后面几段的指令会复用已建的团队，不会每段都重新建一个。
      const lines = flow?.teamMode ? [AGENT_TEAMS_COMMAND, ''] : []
      const expertLines = expertInstructionLines(pick)
      if (expertLines.length) {
        lines.push(...expertLines)
        lines.push('')
      }
      lines.push(`请接手下面这条任务的「${name}」阶段（第 ${index + 1}/${(flow?.stages ?? []).length} 阶段）。`)
      lines.push('')
      lines.push(`任务标题：${flow.title}`)
      if (flow.recordId) lines.push(`任务记录：${flow.recordId}`)
      if (flow.teamName) lines.push(`负责团队：${flow.teamName}`)
      lines.push(`工作目录：${settings.projectDir || '（还没选择项目目录）'}`)
      const previous = (flow?.stages ?? []).slice(0, Math.max(0, index))
      if (previous.length) {
        lines.push('')
        lines.push('前面阶段的进展（凭据来自上一阶段自己的产出，可以直接引用）：')
        for (const entry of previous) {
          const evs = (entry.evidence ?? []).map(evidenceBrief).filter(Boolean)
          const bits = []
          if (entry.note) bits.push(`备注：${entry.note}`)
          bits.push(evs.length ? `凭据：${evs.join('；')}` : '凭据：无')
          lines.push(`- ${FLOW_STAGE_NAME[entry.id] ?? entry.id}：${FLOW_STATUS_LABEL[entry.status] ?? entry.status}（${bits.join(' / ')}）`)
        }
      }
      lines.push('')
      lines.push('【本阶段要做的】')
      for (const [order, brief] of flowStageBrief(stage.id).entries()) lines.push(`${order + 1}. ${brief}`)
      if (stage.note) {
        lines.push('')
        lines.push(`【补充说明（工作台里记的）】`)
        lines.push(stage.note)
      }
      if (skills?.items?.length) {
        lines.push('')
        lines.push(`可用 skill（节选）：${skills.items.slice(0, 8).map((entry) => entry.name).join('、')}`)
      }
      lines.push('')
      lines.push('红线：')
      lines.push(`1. 只做「${name}」这一段，不要跳到后面的阶段；后面的事由别的阶段来做。`)
      lines.push('2. 做完必须给出凭据，不能只写「已完成」。凭据是下面几类里的至少一种：')
      lines.push('   - 改动文件清单（git diff --stat 那种，一行一个文件）')
      lines.push('   - 跑过的命令 + 输出摘要（构建、启动、脚本执行都算）')
      lines.push('   - 测试结果（用例数、通过/失败条数；失败要写清是哪条）')
      lines.push('   - PR / CI / 构建结果的链接')
      lines.push('   - 需求分析、评审这类阶段的凭据是结论清单 + 依据；项目里已有 spec 文档时，附上它的路径')
      lines.push('3. 凭据要能一行一条贴回工作台，别写成散文；给不出凭据就明确说「未完成」并写清卡在哪。')
      return lines.join('\n')
    }

    /**
     * AI 全流程：选一条任务 + 一个专家/专家团，按「需求分析 → 代码开发 → 代码评审 → QA 测试」
     * 四段推进。每个阶段都能复制指令、发进当前对话、记状态与备注；受阻可以重试。
     */
    function FlowModule({ state, tables, expertData, service, onOpenTable }) {
      const [flows, setFlows] = useState([])
      const [records, setRecords] = useState([])
      const [tasksLoading, setTasksLoading] = useState(false)
      const [pickRecord, setPickRecord] = useState('')
      const [executor, setExecutor] = useState('')
      const [teamMode, setTeamMode] = useState(false)
      const [busy, setBusy] = useState(false)
      const [failure, setFailure] = useState(null)
      const [toast, setToast] = useState('')
      const [notes, setNotes] = useState({})
      const [evDraft, setEvDraft] = useState({})
      const [pendingConfirm, setPendingConfirm] = useState(null)
      const [specItems, setSpecItems] = useState([])
      const [specNote, setSpecNote] = useState('')
      const [specCheck, setSpecCheck] = useState({})
      const settings = state?.settings ?? {}
      const taskTable = (tables ?? []).find((table) => table.kind === 'task') ?? null
      const taskRecords = records

      /** 台账：全部流水线的凭据总量与「无凭据完成」的阶段数。 */
      const ledger = useMemo(() => {
        let evidence = 0
        let unverified = 0
        for (const flow of flows) {
          const stats = flowEvidenceOf(flow)
          evidence += stats.evidence
          unverified += stats.unverified
        }
        return { evidence, unverified }
      }, [flows])

      const options = useMemo(() => {
        const list = []
        for (const team of expertData?.teams ?? []) list.push({ value: `team:${team.id}`, label: `专家团 · ${team.name || team.id}`, team })
        for (const expert of expertData?.experts ?? []) {
          list.push({ value: `expert:${expert.agentId}`, label: `专家 · ${expertLabel(expert)}`, expert })
        }
        return list
      }, [expertData])

      useEffect(() => {
        const preferred = String(settings.expert ?? '')
        if (preferred && options.some((option) => option.value === preferred)) setExecutor(preferred)
        else if (!executor && options.length) setExecutor(options[0].value)
      }, [options, settings.expert, executor])

      /** 新建流水线的执行方式：默认取设置页里的全局默认，开始前还能按条改。 */
      useEffect(() => {
        setTeamMode(String(settings.flowTeamMode ?? 'true') === 'true')
      }, [settings.flowTeamMode])

      const loadFlows = useCallback(async () => {
        try {
          const result = await api('/flows')
          setFlows(result.items ?? [])
        } catch (error) {
          setFailure({ message: error.message })
        }
      }, [])

      /** spec 由项目里的 skill 生成，工作台只扫出来当「规格」类凭据的候选。 */
      const loadSpecs = useCallback(async () => {
        try {
          const result = await api('/spec-scan')
          setSpecItems(Array.isArray(result.items) ? result.items : [])
          setSpecNote(result.ok ? '' : String(result.error ?? ''))
        } catch (error) {
          setSpecItems([])
          setSpecNote(`spec 扫描失败：${error.message}`)
        }
      }, [])

      const loadTasks = useCallback(async () => {
        if (!taskTable) return
        setTasksLoading(true)
        try {
          const result = await api(`/records?table=${encodeURIComponent(taskTable.key)}`)
          setRecords(result.items ?? [])
        } catch (error) {
          setFailure({ message: error.message, detail: error.payload?.detail })
        } finally {
          setTasksLoading(false)
        }
      }, [taskTable?.key])

      useEffect(() => {
        loadFlows()
      }, [loadFlows])
      useEffect(() => {
        loadSpecs()
      }, [loadSpecs])
      useEffect(() => {
        loadTasks()
      }, [loadTasks])

      /** 专家/专家团标识（team:xxx / expert:xxx）-> 可渲染的角色对象。 */
      const pickOf = (value) => resolveExpertPick({ expert: String(value ?? '') }, expertData)

      const start = async () => {
        const record = taskRecords.find((entry) => (entry.id || entry.title) === pickRecord)
        if (!record) {
          setFailure({ message: '先选一条开发任务；没有任务就先在任务表里建一条，或到「设置」里选对项目目录' })
          return
        }
        setBusy(true)
        setFailure(null)
        try {
          const option = options.find((entry) => entry.value === executor)
          const result = await api('/flows', {
            method: 'POST',
            body: JSON.stringify({
              recordId: record.id,
              tableKey: taskTable?.key ?? '',
              title: record.title,
              team: executor,
              teamName: option?.label ?? '',
              teamMode,
            }),
          })
          setFlows(result.items ?? [])
          setToast(`已开始「${record.title}」的全流程，从「需求分析」开始${teamMode ? '（团队执行）' : ''}。`)
        } catch (error) {
          setFailure({ message: error.message })
        } finally {
          setBusy(false)
        }
      }

      const setStage = async (flow, stage, status, note) => {
        // 服务端也有兜底（done 无凭据会被降级），这里先拦一次是为了让人知道自己在做「无凭据完成」。
        if (status === 'done' && !(stage.evidence?.length)) {
          setPendingConfirm(`${flow.id}:${stage.id}`)
          return
        }
        try {
          const result = await api('/flows/stage', {
            method: 'POST',
            body: JSON.stringify({ id: flow.id, stage: stage.id, status, note }),
          })
          setFlows(result.items ?? [])
          if (result.downgraded) setToast('这一阶段还没有凭据，已记成「已完成 · 无凭据」')
        } catch (error) {
          setToast(`记状态失败：${error.message}`)
        }
      }

      const confirmUnverified = async () => {
        const key = pendingConfirm
        if (!key) return
        const [flowId, stageId] = key.split(':')
        const flow = flows.find((entry) => entry.id === flowId)
        const stage = flow?.stages.find((entry) => entry.id === stageId)
        setPendingConfirm(null)
        if (!flow || !stage) return
        const note = notes[key] ?? stage.note ?? ''
        try {
          const result = await api('/flows/stage', {
            method: 'POST',
            body: JSON.stringify({ id: flow.id, stage: stage.id, status: 'done_unverified', note }),
          })
          setFlows(result.items ?? [])
          setToast('已记成「已完成 · 无凭据」——台账里单独统计，不算失败')
        } catch (error) {
          setToast(`记状态失败：${error.message}`)
        }
      }

      const draftOf = (flow, stage) => evDraft[`${flow.id}:${stage.id}`] ?? {}

      const toggleEv = (flow, stage) => {
        const key = `${flow.id}:${stage.id}`
        const current = draftOf(flow, stage)
        setEvDraft({
          ...evDraft,
          [key]: { ...current, open: !current.open, kind: current.kind || 'command', summary: current.summary ?? '' },
        })
      }

      const addEvidence = async (flow, stage) => {
        const key = `${flow.id}:${stage.id}`
        const draft = draftOf(flow, stage)
        const kind = draft.kind || 'command'
        const summary = String(draft.summary ?? '').trim()
        if (!summary) {
          setToast('凭据不能为空：写清楚改了什么 / 跑了什么命令 / 结果如何')
          return
        }
        try {
          const result = await api('/flows/evidence', {
            method: 'POST',
            body: JSON.stringify({ id: flow.id, stage: stage.id, kind, summary, ref: draft.specPath || '' }),
          })
          setFlows(result.items ?? [])
          setEvDraft({ ...evDraft, [key]: { open: false, kind, summary: '', specPath: '' } })
          setSpecCheck({ ...specCheck, [key]: null })
          setToast(`已记一条「${EVIDENCE_KIND_LABEL[kind] ?? kind}」凭据`)
        } catch (error) {
          setToast(`记凭据失败：${error.message}`)
        }
      }

      const removeEvidence = async (flow, stage, entry) => {
        try {
          const result = await api('/flows/evidence/remove', {
            method: 'POST',
            body: JSON.stringify({ id: flow.id, stage: stage.id, at: entry.at }),
          })
          setFlows(result.items ?? [])
        } catch (error) {
          setToast(`删凭据失败：${error.message}`)
        }
      }

      /** 选一条项目里的 spec：顺手做一次「验收标准能不能失败」的检查，不合格只标黄不阻断。 */
      const pickSpec = async (flow, stage, path) => {
        const key = `${flow.id}:${stage.id}`
        if (!path) {
          setSpecCheck({ ...specCheck, [key]: null })
          setEvDraft({ ...evDraft, [key]: { ...draftOf(flow, stage), specPath: '', summary: '' } })
          return
        }
        try {
          const result = await api('/spec-read', { method: 'POST', body: JSON.stringify({ path }) })
          const checks = result.checks ?? { found: false, total: 0, weak: [] }
          const name = result.name ?? String(path).split(/[\\/]/).pop()
          const summary = checks.found
            ? `${name}（验收标准 ${checks.total} 条${checks.weak.length ? `，${checks.weak.length} 条不可判定` : '，全部可判定'}）`
            : `${name}（没找到「验收标准」段落）`
          setSpecCheck({ ...specCheck, [key]: { name, checks } })
          setEvDraft({ ...evDraft, [key]: { ...draftOf(flow, stage), specPath: path, summary } })
        } catch (error) {
          setSpecCheck({ ...specCheck, [key]: { error: error.message } })
        }
      }

      const copyStage = async (flow, stage) => {
        const text = stageInstruction({ flow, stage, settings, pick: pickOf(flow.team), skills: null })
        try {
          await navigator.clipboard.writeText(text)
          setToast(`已复制「${FLOW_STAGE_NAME[stage.id] ?? stage.id}」阶段的开工指令`)
        } catch {
          setToast('剪贴板不可用，复制失败')
        }
      }

      const sendStage = async (flow, stage) => {
        const text = stageInstruction({ flow, stage, settings, pick: pickOf(flow.team), skills: null })
        const session = await api('/composer/session').catch(() => ({}))
        const sent = await promptCurrentSession(service?.sessions, session?.sessionId, text)
        if (sent.ok) {
          setToast(`已把「${FLOW_STAGE_NAME[stage.id] ?? stage.id}」阶段发进当前对话`)
          await setStage(flow, stage, 'running', stage.note)
          return
        }
        try {
          await navigator.clipboard.writeText(text)
          setToast(`${sent.reason}；已改为复制这一阶段的指令`)
        } catch {
          setToast(sent.reason)
        }
      }

      const removeFlow = async (flow) => {
        try {
          const result = await api('/flows/remove', { method: 'POST', body: JSON.stringify({ id: flow.id }) })
          setFlows(result.items ?? [])
          setToast('已移除这条流水线（任务和飞书表不受影响）')
        } catch (error) {
          setToast(`移除失败：${error.message}`)
        }
      }

      const noteOf = (flow, stage) => notes[`${flow.id}:${stage.id}`] ?? stage.note ?? ''

      return h(
        'div',
        { className: 'rdw-body' },
        h(
          'div',
          { className: 'rdw-head' },
          h('h2', null, 'AI 全流程'),
          h('span', { className: 'rdw-count' }, `${flows.length} 条流水线 · 四段：需求分析 → 代码开发 → 代码评审 → QA 测试`),
          h('span', { className: 'rdw-count' }, `凭据 ${ledger.evidence} 条${ledger.unverified ? ` · 无凭据完成 ${ledger.unverified} 个阶段` : ''}`),
          h('span', { className: 'rdw-grow' }),
          h('button', { className: 'rdw-btn', onClick: () => { loadFlows(); loadTasks() } }, '刷新'),
          taskTable ? h('button', { className: 'rdw-btn', onClick: () => onOpenTable && onOpenTable(taskTable.key) }, '在任务表里看') : null,
        ),
        h(
          'div',
          { className: 'rdw-scroll' },
          h(
            'div',
            { className: 'rdw-card' },
            h(
              'div',
              { className: 'rdw-toolbar' },
              h('strong', null, '开一条新流水线'),
              h('span', { className: 'rdw-grow' }),
              h('span', { className: 'rdw-note' }, '一条任务一条流水线；四段各自留证，方便回溯'),
            ),
            h(
              'div',
              { className: 'rdw-picker' },
              h('label', { htmlFor: 'rdw-flow-task' }, '开发任务'),
              h(
                'select',
                {
                  id: 'rdw-flow-task',
                  className: 'rdw-select',
                  value: pickRecord,
                  onChange: (event) => setPickRecord(event.target.value),
                },
                h('option', { value: '' }, tasksLoading ? '读取任务中…' : taskTable ? `（选一条任务，共 ${taskRecords.length} 条）` : '（还没认到开发任务表）'),
                ...taskRecords.map((record) => h('option', { key: record.id || record.title, value: record.id || record.title }, `${record.code ? `${record.code} ` : ''}${record.title}`)),
              ),
              h('label', { htmlFor: 'rdw-flow-exec' }, '谁来跑'),
              h(
                'select',
                {
                  id: 'rdw-flow-exec',
                  className: 'rdw-select',
                  value: executor,
                  onChange: (event) => setExecutor(event.target.value),
                },
                h('option', { value: '' }, options.length ? '（选一个专家或专家团）' : '（还没有专家，先去「专家与专家团」建一个）'),
                ...options.map((option) => h('option', { key: option.value, value: option.value }, option.label)),
              ),
              h('label', { className: 'rdw-checkrow', title: '勾上后每个阶段指令以 /agent-teams 开头，真的拉团队执行；建团队时要在计划里点一次 Approve' },
                h('input', { type: 'checkbox', checked: teamMode, onChange: (event) => setTeamMode(event.target.checked) }),
                h('span', null, '团队执行（每段要审批）'),
              ),
              h('button', { className: 'rdw-btn primary', disabled: busy, onClick: start }, busy ? '创建中…' : '开始全流程'),
            ),
            h('div', { className: 'rdw-note', style: { marginTop: 6 } }, teamMode
              ? '当前是团队执行：每段指令以 /agent-teams 开头，会真拉 AgentTeams（同一会话里后续阶段复用同一个团队）。「谁来跑」选专家团就按团的分工建队；选单个专家则以他的身份组队，成员由 captain 定。'
              : '当前是单会话执行：阶段指令交给当前会话直接干，不起团队。勾上上面的「团队执行」才走 AgentTeams。'),
            h('div', { className: 'rdw-note', style: { marginTop: 6 } }, '提示：阶段指令可以「复制」自己贴给 AI，也可以直接「发进对话」让当前会话接着干；两个入口都会带上你选的专家/专家团角色。'),
          ),
          toast ? h('div', { className: 'rdw-note', style: { marginTop: 8 } }, toast) : null,
          failure
            ? h('div', { className: 'rdw-error', style: { marginTop: 8 } }, `${failure.message}${failure.detail ? `：${String(failure.detail).slice(0, 300)}` : ''}`)
            : null,
          flows.length
            ? h('div', { style: { marginTop: 10 } }, ...flows.map((flow) =>
                h(
                  'div',
                  { key: flow.id, className: 'rdw-card', style: { marginBottom: 10 } },
                  h(
                    'div',
                    { className: 'rdw-toolbar' },
                    h('strong', null, flow.title || '（无标题任务）'),
                    flow.teamName ? h(Chip, null, flow.teamName) : null,
                    flow.teamMode ? h(Chip, { tone: 'ok' }, '团队执行') : h(Chip, null, '单会话'),
                    h('span', { className: 'rdw-grow' }),
                    h('span', { className: 'rdw-note' }, `${flowPercentOf(flow)}%`),
                    h('button', { className: 'rdw-btn', onClick: () => removeFlow(flow) }, '移除'),
                  ),
                  h('div', { className: 'rdw-bar', style: { marginTop: 6 } }, h('i', { style: { width: `${flowPercentOf(flow)}%` } })),
                  h('div', { style: { marginTop: 10 } }, ...flow.stages.map((stage) => {
                    const stageKey = `${flow.id}:${stage.id}`
                    const draft = draftOf(flow, stage)
                    const evs = stage.evidence ?? []
                    const check = specCheck[stageKey]
                    return h(
                      'div',
                      { key: stage.id, className: 'rdw-stage' },
                      h(
                        'div',
                        { className: 'rdw-stage-main' },
                        h('span', { className: 'rdw-stage-name' }, FLOW_STAGE_NAME[stage.id] ?? stage.id),
                        h('span', { className: 'rdw-note' }, flowStageBrief(stage.id)[0]),
                        stage.at ? h('span', { className: 'rdw-note' }, `最近更新：${formatTime(stage.at)}`) : null,
                      ),
                      h(
                        'div',
                        { className: 'rdw-stage-actions' },
                        h(Chip, { tone: FLOW_STATUS_TONE[stage.status] }, FLOW_STATUS_LABEL[stage.status] ?? stage.status),
                        evs.length ? h(Chip, { tone: 'ok' }, `凭据 ${evs.length}`) : h(Chip, { tone: 'warn' }, '无凭据'),
                        h('button', { className: 'rdw-btn', onClick: () => sendStage(flow, stage) }, '发进对话'),
                        h('button', { className: 'rdw-btn', onClick: () => copyStage(flow, stage) }, '复制指令'),
                        h('button', { className: 'rdw-btn', onClick: () => toggleEv(flow, stage) }, draft.open ? '收起' : '贴凭据'),
                        FLOW_STATUS_ORDER.filter((status) => status !== stage.status).map((status) =>
                          h('button', { key: status, className: 'rdw-btn', onClick: () => setStage(flow, stage, status, noteOf(flow, stage)) }, FLOW_STATUS_LABEL[status]),
                        ),
                      ),
                      h(
                        'div',
                        { className: 'rdw-stage-note' },
                        h('input', {
                          className: 'rdw-input',
                          placeholder: '这一阶段的结论/卡点（随手记，随状态一起存；备注不算凭据）',
                          'aria-label': `${FLOW_STAGE_NAME[stage.id] ?? stage.id} 的备注`,
                          value: noteOf(flow, stage),
                          onChange: (event) => setNotes({ ...notes, [stageKey]: event.target.value }),
                          onKeyDown: (event) => {
                            if (event.key === 'Enter') setStage(flow, stage, stage.status, noteOf(flow, stage))
                          },
                        }),
                        h('button', { className: 'rdw-btn', onClick: () => setStage(flow, stage, stage.status, noteOf(flow, stage)) }, '存备注'),
                        stage.status === 'blocked' ? h('button', { className: 'rdw-btn', onClick: () => setStage(flow, stage, 'running', `重试：${noteOf(flow, stage)}`) }, '重试这一阶段') : null,
                      ),
                      evs.length
                        ? h('div', { className: 'rdw-ev-list' }, ...evs.map((entry, evIndex) =>
                            h(
                              'div',
                              { key: `${entry.at}-${evIndex}`, className: 'rdw-ev-item' },
                              h('span', { className: 'rdw-ev-kind' }, EVIDENCE_KIND_LABEL[entry.kind] ?? entry.kind),
                              h('span', { className: 'rdw-ev-text', title: entry.summary }, entry.summary),
                              h('button', { className: 'rdw-btn tiny', onClick: () => removeEvidence(flow, stage, entry) }, '删'),
                            ),
                          ))
                        : null,
                      draft.open
                        ? h(
                            'div',
                            { className: 'rdw-ev-add' },
                            h(
                              'select',
                              {
                                className: 'rdw-select',
                                'aria-label': '凭据类型',
                                value: draft.kind || 'command',
                                onChange: (event) => setEvDraft({
                                  ...evDraft,
                                  [stageKey]: { ...draft, kind: event.target.value, summary: event.target.value === 'spec' ? '' : (draft.summary ?? ''), specPath: event.target.value === 'spec' ? draft.specPath : '' },
                                }),
                              },
                              ...EVIDENCE_KIND_ORDER.map((kind) => h('option', { key: kind, value: kind }, EVIDENCE_KIND_LABEL[kind])),
                            ),
                            (draft.kind || 'command') === 'spec'
                              ? h(
                                  'select',
                                  {
                                    className: 'rdw-select',
                                    'aria-label': '选项目里的 spec 文档',
                                    value: draft.specPath || '',
                                    onChange: (event) => pickSpec(flow, stage, event.target.value),
                                  },
                                  h('option', { value: '' }, specItems.length ? `（选一份 spec，共 ${specItems.length} 份）` : (specNote || '（项目里没扫到 spec 文档）')),
                                  ...specItems.slice(0, 60).map((item) => h('option', { key: item.path, value: item.path }, item.name)),
                                )
                              : null,
                            h('input', {
                              className: 'rdw-input',
                              placeholder: EVIDENCE_HINT[draft.kind || 'command'] || '凭据内容（一行一条）',
                              'aria-label': '凭据内容',
                              value: draft.summary ?? '',
                              onChange: (event) => setEvDraft({ ...evDraft, [stageKey]: { ...draft, summary: event.target.value } }),
                              onKeyDown: (event) => { if (event.key === 'Enter') addEvidence(flow, stage) },
                            }),
                            h('button', { className: 'rdw-btn is-primary', onClick: () => addEvidence(flow, stage) }, '记下'),
                          )
                        : null,
                      check?.checks?.weak?.length
                        ? h(
                            'div',
                            { className: 'rdw-ev-warn' },
                            h('strong', null, `验收标准有 ${check.checks.weak.length} 条不可判定：`),
                            ...check.checks.weak.slice(0, 3).map((entry) =>
                              h('div', { key: entry.index }, `${entry.index}. ${entry.text} —— ${entry.reasons.join('；')}`)),
                          )
                        : null,
                      check?.checks && !check.checks.found
                        ? h('div', { className: 'rdw-ev-warn' }, `${check.name}：文档里没找到「验收标准 / Acceptance Criteria」段落，没法判断能不能失败。`)
                        : null,
                      check?.error ? h('div', { className: 'rdw-ev-warn' }, `读 spec 失败：${check.error}`) : null,
                    )
                  })),
                ),
              ))
            : h('div', { className: 'rdw-empty', style: { marginTop: 10 } }, taskTable
                ? '还没有流水线。选一条开发任务 + 一个专家或专家团，点「开始全流程」。'
                : '还没认到开发任务表（项目里要有 .dev-task-sources.json）。先在「设置」里选项目目录。'),
        ),
        pendingConfirm
          ? h(
              'div',
              { className: 'rdw-mask', role: 'presentation', onClick: () => setPendingConfirm(null) },
              h(
                'div',
                {
                  className: 'rdw-modal',
                  role: 'dialog',
                  'aria-modal': 'true',
                  'aria-label': '确认无凭据完成',
                  style: { width: 'min(480px,92vw)' },
                  onClick: (event) => event.stopPropagation(),
                },
                h(
                  'div',
                  { className: 'rdw-modal-head' },
                  h('strong', null, '这一阶段还没有凭据'),
                  h('span', { className: 'rdw-grow' }),
                  h('button', { className: 'rdw-btn', onClick: () => setPendingConfirm(null) }, '取消'),
                ),
                h('div', { className: 'rdw-note', style: { marginBottom: 8 } }, '可以标完成，但会记成「已完成 · 无凭据」，台账里单独统计。这不是失败，只是让人看得见哪几条是靠自觉完成的。'),
                h('div', { className: 'rdw-note' }, '更好的选择是先「贴凭据」：改了哪些文件、跑了什么命令、结果如何，一行一条。备注不算凭据。'),
                h(
                  'div',
                  { className: 'rdw-toolbar', style: { marginTop: 12 } },
                  h('button', { className: 'rdw-btn is-primary', onClick: confirmUnverified }, '仍标为已完成（无凭据）'),
                  h('button', { className: 'rdw-btn', onClick: () => setPendingConfirm(null) }, '先去贴凭据'),
                ),
              ),
            )
          : null,
      )
    }

    function BusinessPanel({ service, entry, conversation, active: frameActive = true, onShowConversation }) {
      ensureStyles()
      const [rootRef, width] = useContainerWidth()
      const [state, setState] = useState(null)
      const [stateError, setStateError] = useState(null)
      const [tables, setTables] = useState([])
      const [view, setView] = useState(null)
      const [runs, setRuns] = useState([])
      const [overview, setOverview] = useState(null)
      const [overviewLoading, setOverviewLoading] = useState(false)
      const [active, setActive] = useState('overview')
      const [showAdd, setShowAdd] = useState(false)
      const [showConversation, setShowConversation] = useState(false)
      const [expertData, setExpertData] = useState(null)
      const uiWorkspace = service?.uiWorkspace

      const reloadState = useCallback(async () => {
        try {
          setState(await api('/state'))
          setStateError(null)
        } catch (error) {
          setStateError(error.message)
        }
      }, [])

      const reloadTables = useCallback(async () => {
        try {
          const result = await api('/tables')
          setTables(result.tables ?? [])
        } catch {
          setTables([])
        }
      }, [])

      const reloadExperts = useCallback(async () => {
        try {
          setExpertData(await api('/experts'))
        } catch {
          setExpertData(null)
        }
      }, [])

      const reloadView = useCallback(async () => {
        try {
          const result = await api('/view')
          setView(result.view ?? null)
        } catch {
          setView(null)
        }
      }, [])

      const reloadRuns = useCallback(async () => {
        try {
          const result = await api('/runs')
          setRuns(result.items ?? [])
        } catch {
          setRuns([])
        }
      }, [])

      const loadOverview = useCallback(async (fresh = false) => {
        setOverviewLoading(true)
        try {
          const result = await api(`/overview${fresh ? '?fresh=1' : ''}`)
          setOverview(result)
          if (Array.isArray(result.runs)) setRuns(result.runs)
        } catch (error) {
          setOverview({ tables: [], error: error.message })
        } finally {
          setOverviewLoading(false)
        }
      }, [])

      const saveViewPatch = useCallback(async (patch) => {
        try {
          const result = await api('/view', { method: 'POST', body: JSON.stringify(patch) })
          setView(result.view ?? null)
          return result.view ?? null
        } catch (error) {
          setStateError(null)
          return null
        }
      }, [])

      const saveTableSlice = useCallback((tableKey, patch) => saveViewPatch({ tables: { [tableKey]: patch } }), [saveViewPatch])

      /** 侧边栏宽度：拖动即时生效，松手才写盘（写进 view.json，全局一份）。 */
      const [railWidth, setRailWidth] = useState(() => clampRailWidth(view?.railWidth))
      const [railDragging, setRailDragging] = useState(false)
      useEffect(() => {
        if (typeof view?.railWidth === 'number') setRailWidth(clampRailWidth(view.railWidth))
      }, [view?.railWidth])

      const startRailDrag = useCallback(
        (event) => {
          if (typeof document === 'undefined') return
          event.preventDefault()
          const startX = event.clientX
          const startWidth = railWidth
          let latest = startWidth
          const onMove = (moveEvent) => {
            latest = clampRailWidth(startWidth + (moveEvent.clientX - startX))
            setRailWidth(latest)
          }
          const onUp = () => {
            document.removeEventListener('mousemove', onMove)
            document.removeEventListener('mouseup', onUp)
            document.body.classList.remove('rdw-rail-resizing')
            setRailDragging(false)
            if (latest !== startWidth) saveViewPatch({ railWidth: latest })
          }
          document.body.classList.add('rdw-rail-resizing')
          setRailDragging(true)
          document.addEventListener('mousemove', onMove)
          document.addEventListener('mouseup', onUp)
        },
        [railWidth, saveViewPatch],
      )

      /** 改模块名字：留空就当没改。 */
      const [renamingId, setRenamingId] = useState('')
      const [renameDraft, setRenameDraft] = useState('')
      // 「更新日志」弹窗：点左栏底部「更新日志」打开，内容来自包内 CHANGELOG.md。
      // 放在本组件 state 序列的最后，避免打乱既有注入式测试的状态下标。
      const [changelog, setChangelog] = useState(null)
      const [changelogOpen, setChangelogOpen] = useState(false)
      const openChangelog = useCallback(async () => {
        setChangelogOpen(true)
        if (changelog) return
        try {
          setChangelog(await api('/changelog'))
        } catch (error) {
          setChangelog({ found: false, sections: [], error: error.message })
        }
      }, [changelog])
      // 「模块数据来源」对话框：每个模块各自一份，openSource 时读该模块当前绑定的表。
      const [sourceFor, setSourceFor] = useState('')
      const [sourceDialog, setSourceDialog] = useState(null)
      const reloadSources = useCallback(async (moduleKey) => {
        try {
          setSourceDialog(await api(`/module-source?module=${encodeURIComponent(moduleKey)}`))
        } catch (error) {
          setSourceDialog({ error: error.message, moduleKey })
        }
      }, [])
      useEffect(() => {
        if (!sourceFor) return
        setSourceDialog(null)
        void reloadSources(sourceFor)
      }, [sourceFor, reloadSources])
      // 「模块工作区」对话框：同样只认这个模块自己的目录。
      const [workspaceFor, setWorkspaceFor] = useState('')
      const [workspaceDialog, setWorkspaceDialog] = useState(null)
      const reloadWorkspace = useCallback(async (moduleKey) => {
        try {
          setWorkspaceDialog(await api(`/workspace?module=${encodeURIComponent(moduleKey)}`))
        } catch (error) {
          setWorkspaceDialog({ error: error.message })
        }
      }, [])
      useEffect(() => {
        if (!workspaceFor) return
        setWorkspaceDialog(null)
        void reloadWorkspace(workspaceFor)
      }, [workspaceFor, reloadWorkspace])
      // 模块列表里那份「改模块目录」的回调。改完必须让内容区重建，否则页面上还显示旧目录：
      //  - 模块自己那份 wsInfo（📁 按钮、开发指令、执行记录都读它）不会自己刷新；
      //  - TableModule 的 key 只跟全局 projectDir 变，模块目录变了它不会重建。
      const [wsEpoch, setWsEpoch] = useState(0)
      const saveModuleWorkspace = useCallback(async (projectDir) => {
        const result = await api('/workspace', { method: 'POST', body: JSON.stringify({ moduleKey: workspaceFor, projectDir }) })
        setWorkspaceDialog(result ?? null)
        await reloadView()
        await reloadTables()
        setWsEpoch((value) => value + 1)
        return result
      }, [workspaceFor, reloadView, reloadTables])
      /** 让用户自己挑一个目录（优先系统对话框，没有就用自带的浏览器）。 */
      const pickDirectoryStarting = useCallback(async (start) => {
        if (uiWorkspace?.pickDirectory) {
          const picked = await uiWorkspace.pickDirectory()
          return picked || ''
        }
        const picked = await new Promise((resolve) => {
          setWorkspacePick({ start: String(start ?? ''), resolve })
        })
        return picked || ''
      }, [uiWorkspace])
      const [workspacePick, setWorkspacePick] = useState(null)
      const renameModule = useCallback(
        async (key, title) => {
          const trimmed = String(title ?? '').trim()
          setRenamingId('')
          if (!trimmed) return
          const current = resolveModules(view, tables)
          const next = current.map((module) => (module.key === key ? { ...module, title: trimmed } : module))
          await saveViewPatch({ modules: next })
        },
        [view, tables, saveViewPatch],
      )

      const handOff = useCallback(
        async (item, note, tableKey, projectDir) => {
          if (!item) return
          try {
            const result = await api('/runs', {
              method: 'POST',
              body: JSON.stringify({
                tableKey: tableKey ?? '',
                recordId: item.id,
                title: item.title,
                projectDir: String(projectDir ?? state?.settings?.projectDir ?? ''),
                status: 'handed-off',
                note: note ?? '',
              }),
            })
            setRuns(result.items ?? [])
          } catch {
            /* 记录失败不影响主流程 */
          }
        },
        [state?.settings?.projectDir],
      )

      const updateRun = useCallback(async (id, status, note) => {
        try {
          const result = await api('/runs/status', { method: 'POST', body: JSON.stringify({ id, status, note: note ?? '' }) })
          setRuns(result.items ?? [])
        } catch {
          /* 忽略 */
        }
      }, [])

      useEffect(() => {
        reloadState()
        reloadTables()
        reloadView()
        reloadRuns()
        reloadExperts()
      }, [reloadState, reloadTables, reloadView, reloadRuns, reloadExperts])

      // 项目目录一变，就重读表 / 专家 / 页面配置。
      // 以前只在挂载时读一次，改了项目目录只 reloadState —— 模块栏和专家都停在旧工程上，
      // 看起来就像「刷新了还是拉不到飞书表、专家也没加载」。首次挂载交给上面那条 effect。
      const lastProjectDirRef = useRef(null)
      useEffect(() => {
        const dir = String(state?.settings?.projectDir ?? '')
        if (lastProjectDirRef.current === null) {
          lastProjectDirRef.current = dir
          return
        }
        if (lastProjectDirRef.current === dir) return
        lastProjectDirRef.current = dir
        reloadTables()
        reloadView()
        reloadExperts()
        loadOverview(true)
      }, [state?.settings?.projectDir, reloadTables, reloadView, reloadExperts, loadOverview])

      useEffect(() => {
        if (active === 'overview') loadOverview(false)
      }, [active, loadOverview])

      const railModules = useMemo(() => {
        const list = [
          { kind: 'overview', id: 'overview', glyph: '📊', label: '总览' },
          { kind: 'flow', id: 'flow', glyph: '🚀', label: 'AI 全流程' },
        ]
        // 需求3：「📄 飞书文档」工具模块默认隐藏（showDocsModule 缺省 false → 老用户也隐藏）。
        // 只是入口隐藏：/docs 等路由、飞书配置、文档缓存全部保留。
        if (view?.showDocsModule === true) list.push({ kind: 'docs', id: 'docs', glyph: '📄', label: '飞书文档' })
        list.push({ kind: 'dev', id: 'dev', glyph: '🛠', label: '项目开发' })
        list.push({ kind: 'experts', id: 'experts', glyph: '🎓', label: '专家与专家团' })
        for (const module of resolveModules(view, tables)) {
          // 模块自带的表用模块 key 当表 key（服务端 /fields、/records 都按它精确取），
          // 否则原来配的那张项目表被换掉后，模块会去借别的表甚至找不到表。
          const ownSource = module.source ? module.sourceResolved ?? module.source : null
          const table = (ownSource
            ? { key: module.key, moduleKey: module.key, label: ownSource.label || ownSource.tableName || module.title, kind: ownSource.readOnly ? 'task' : 'requirement', own: true }
            : null) ?? tables.find((entry) => entry.key === module.tableKey)
          list.push({
            kind: 'table',
            id: module.key,
            glyph: table?.kind === 'task' ? '🧰' : '📋',
            label: module.title || table?.label || module.tableKey,
            module,
            table,
            // 种子/模板模块（还没绑表）：点进去是「先把它配上」的引导页，而不是空清单。
            seed: module.seed === true || (!table && !module.source),
          })
        }
        list.push({ kind: 'skills', id: 'skills', glyph: '🧩', label: '技能与规范' })
        // 外部接口调用日志：独立模块（与技能/开发/专家并列），不再是页头 tab。
        list.push({ kind: 'logs', id: 'logs', glyph: '🧾', label: '调用日志' })
        // 全局设置：独立模块（左栏最底部），集中放全局参数。
        list.push({ kind: 'settings', id: 'settings', glyph: '⚙️', label: '设置' })
        return list
      }, [view, tables])

      const activeEntry = railModules.find((entry) => entry.id === active) ?? railModules[0]

      // 需求3（T3-06）：当前停在的入口被隐藏（比如停在 docs 时关掉 showDocsModule）→ 自动回落「总览」，不白屏。
      // activeEntry 的 ?? railModules[0] 已保证渲染不白屏，这里再把 active 状态本身校正回来，
      // 否则下次重新显示 docs 时 active 还停在旧值、行为不直观。
      useEffect(() => {
        if (active && !railModules.some((entry) => entry.id === active)) setActive('overview')
      }, [active, railModules])

      const addModule = async (table, viewMode) => {
        const current = resolveModules(view, tables)
        const next = [...current, { key: `${table.key}#${Date.now().toString(36)}`, tableKey: table.key, title: `${table.label}（${VIEW_LABEL[viewMode]}）`, view: viewMode }]
        const saved = await saveViewPatch({ modules: next })
        setActive(next[next.length - 1].key)
        setShowAdd(false)
        return saved
      }

      const removeModule = async (key) => {
        const current = resolveModules(view, tables)
        const next = current.filter((module) => module.key !== key)
        await saveViewPatch({ modules: next })
        if (active === key) setActive('overview')
      }

      /** 读一张表的真实字段名：模板里的列只留这张表真有的，读不到就交给「自动列」。 */
      const fieldNamesOf = async (tableKey) => {
        try {
          const schema = await api(`/fields?table=${encodeURIComponent(tableKey)}`)
          return (schema?.fields ?? []).map((field) => field?.name).filter(Boolean)
        } catch {
          return []
        }
      }

      /** 按标准模板新增模块：一次把「模块 + 这张表的列/分组预设」都写进去。 */
      const addModuleFromTemplate = async (template, table) => {
        const current = resolveModules(view, tables)
        // 没认到表也允许按模板建模块：建一个等用户配表的占位模块（tableKey 用模板名，不撞车）。
        const stamp = Date.now().toString(36)
        const module = table
          ? {
              key: `${template.id}:${table.key}#${stamp}`,
              tableKey: table.key,
              title: templateTitle(template, table),
              view: template.view,
              template: template.id,
            }
          : {
              key: `${template.id}:blank#${stamp}`,
              tableKey: `${template.id}:blank#${stamp}`,
              title: template.name,
              view: template.view,
              template: template.id,
              seed: true,
            }
        if (!table) {
          const saved = await saveViewPatch({ modules: [...current, module] })
          setActive(module.key)
          setShowAdd(false)
          return saved
        }
        const fieldNames = await fieldNamesOf(table.key)
        const saved = await saveViewPatch({ modules: [...current, module], tables: { [table.key]: templateSlice(template, fieldNames) } })
        setActive(module.key)
        setShowAdd(false)
        return saved
      }

      /**
       * 把模板预设套到已有模块上（含老版本新增、没带模板信息的模块）：
       * 视图与名称保留用户当前的选择，只补列与分组 —— 这样「自定义过」也不会被一把抹平。
       */
      const applyTemplateToModule = async (module) => {
        const table = tables.find((entry) => entry.key === module?.tableKey) ?? null
        const template = moduleTemplate(module?.template) ?? (table ? templateForTableKind(table.kind) : null)
        if (!template || !module?.tableKey) return null
        const current = resolveModules(view, tables)
        const next = current.map((item) => (item.key === module.key ? { ...item, template: template.id } : item))
        const fieldNames = await fieldNamesOf(module.tableKey)
        return saveViewPatch({ modules: next, tables: { [module.tableKey]: templateSlice(template, fieldNames) } })
      }

      /** 换模块视图：模板只给默认值，用户可以随时改成清单 / 看板 / 进度。 */
      const changeModuleView = async (key, nextView) => {
        if (!['list', 'board', 'progress'].includes(nextView)) return null
        const current = resolveModules(view, tables)
        return saveViewPatch({ modules: current.map((module) => (module.key === key ? { ...module, view: nextView } : module)) })
      }

      const openTable = (tableKey) => {
        const found = railModules.find((entry) => entry.module?.tableKey === tableKey)
        if (found) setActive(found.id)
        else addModule(tables.find((table) => table.key === tableKey) ?? { key: tableKey, label: tableKey }, 'list')
      }

      const narrow = width > 0 && width < 430

      /** 收起工作台：回到宿主的普通会话视图。 */
      const leave = () => {
        try {
          if (typeof service?.desktopWorkbenches?.leave === 'function') service.desktopWorkbenches.leave()
          else if (typeof service?.layout?.selectPanel === 'function') service.layout.selectPanel(null)
        } catch {
          /* 宿主没提供就忽略 */
        }
      }

      /** 自定义框架外壳：自己的顶栏（含 Windows 标题栏留白）+ 主体。 */
      const shell = (body) =>
        h(
          'section',
          { className: 'rdw-frame', 'aria-label': 'AI Native 工作台' },
          h(
            'div',
            { className: 'rdw-hostbar', style: { paddingTop: hasWindowsTitlebar() ? '44px' : '8px' } },
            h('strong', null, 'AI Native 工作台'),
            h('span', { className: 'rdw-note' }, state?.settings?.projectDir ? state.settings.projectDir.split(/[\\/]/).filter(Boolean).pop() : '未选项目'),
            h('span', { className: 'rdw-grow' }),
            h(
              'button',
              {
                className: 'rdw-btn',
                'aria-expanded': showConversation ? 'true' : 'false',
                // 官方 Harness 里没有可内嵌的对话区：点「展开对话」直接切回宿主的原生对话面板，
                // 需要工作台时从左栏图标再点回来（比原地提示一句"宿主没有提供对话区"更顺手）。
                onClick: () => {
                  if (typeof onShowConversation === 'function' && !conversation) {
                    onShowConversation()
                    return
                  }
                  setShowConversation(!showConversation)
                },
              },
              showConversation ? '收起对话' : '展开对话',
            ),
            h('button', { className: 'rdw-btn', onClick: leave }, '收起工作台'),
          ),
          h('div', { className: 'rdw-frame-body' }, body),
        )

      if (stateError) {
        return shell(
          h(
            'div',
            { className: 'rdw-business-host', style: { flex: '1 1 100%', display: 'block', overflow: 'auto', padding: 12 } },
            h('div', { className: 'rdw-error' }, `工作台服务不可用：${stateError}`, h('div', { style: { marginTop: 8 } }, h('button', { className: 'rdw-btn', onClick: reloadState }, '重试'))),
          ),
        )
      }

      return shell([
        h(
          'div',
          {
            key: 'business',
            className: 'rdw-business-host',
            style: { containerType: 'inline-size', containerName: 'rdw-business', flex: showConversation ? '1 1 62%' : '1 1 100%' },
          },
          h(
            'div',
            { className: `rdw-root${narrow ? ' rdw-narrow' : ''}`, ref: rootRef },
            h(
              'nav',
              {
                className: 'rdw-rail',
                'aria-label': '工作台模块',
                style: narrow ? undefined : { flex: `0 0 ${railWidth}px`, width: `${railWidth}px` },
              },
              h('div', { className: 'rdw-rail-title' }, 'AI Native 工作台'),
              ...railModules.map((entry) =>
                h(
                  'div',
                  { key: entry.id, className: 'rdw-mod-row' },
                  renamingId === entry.id
                    ? h('input', {
                        className: 'rdw-mod-rename',
                        autoFocus: true,
                        value: renameDraft,
                        'aria-label': `模块名称：${entry.label}`,
                        onChange: (event) => setRenameDraft(event.target.value),
                        onKeyDown: (event) => {
                          if (event.key === 'Enter') renameModule(entry.id, renameDraft)
                          if (event.key === 'Escape') {
                            setRenamingId('')
                            setRenameDraft('')
                          }
                        },
                        onBlur: () => renameModule(entry.id, renameDraft),
                      })
                    : h(
                        'button',
                        {
                          className: 'rdw-mod',
                          'aria-current': activeEntry?.id === entry.id ? 'true' : 'false',
                          title: entry.label,
                          onClick: () => {
                            setActive(entry.id)
                            setShowAdd(false)
                          },
                          onDoubleClick: () => {
                            if (entry.kind !== 'table') return
                            setRenamingId(entry.id)
                            setRenameDraft(entry.label)
                          },
                        },
                        h('span', { className: 'rdw-mod-glyph', 'aria-hidden': 'true' }, entry.glyph),
                        h('span', { className: 'rdw-mod-label' }, entry.label),
                      ),
                  entry.kind === 'table' && renamingId !== entry.id
                    ? h(
                        'button',
                        {
                          className: 'rdw-mod-edit',
                          title: `改模块名称：${entry.label}`,
                          'aria-label': `改模块名称：${entry.label}`,
                          onClick: (event) => {
                            event.stopPropagation()
                            setRenamingId(entry.id)
                            setRenameDraft(entry.label)
                          },
                        },
                        '✎',
                      )
                    : null,
                  entry.kind === 'table' && renamingId !== entry.id
                    ? h(
                        'button',
                        {
                          className: 'rdw-mod-edit',
                          title: `设置这个模块的飞书表格：${entry.label}`,
                          'aria-label': `设置数据来源：${entry.label}`,
                          onClick: (event) => {
                            event.stopPropagation()
                            setSourceFor(entry.id)
                            setActive(entry.id)
                          },
                        },
                        '🔗',
                      )
                    : null,
                  entry.kind === 'table' && renamingId !== entry.id
                    ? h(
                        'button',
                        {
                          className: 'rdw-mod-edit',
                          title: `设置这个模块的工作区（只影响这个模块）：${entry.label}`,
                          'aria-label': `设置工作区：${entry.label}`,
                          onClick: (event) => {
                            event.stopPropagation()
                            setWorkspaceFor(entry.id)
                            setActive(entry.id)
                          },
                        },
                        '📁',
                      )
                    : null,
                ),
              ),
              h(
                'button',
                { className: 'rdw-mod rdw-mod-add', onClick: () => setShowAdd(!showAdd) },
                h('span', { className: 'rdw-mod-glyph', 'aria-hidden': 'true' }, '＋'),
                h('span', { className: 'rdw-mod-label' }, '添加模块'),
              ),
              h(
                'div',
                { className: 'rdw-rail-foot' },
                h('span', { className: 'rdw-note' }, `v${WORKBENCH_VERSION}`),
                h('button', {
                  className: 'rdw-btn',
                  style: { padding: '0 4px', minWidth: 0, height: 18, lineHeight: '18px', fontSize: 11 },
                  title: '看这个版本改了什么',
                  'aria-label': '查看更新日志',
                  onClick: openChangelog,
                }, '更新日志'),
                h('button', { className: 'rdw-btn', onClick: leave }, '收起工作台'),
              ),
            ),
            narrow
              ? null
              : h('div', {
                  className: `rdw-rail-resizer${railDragging ? ' is-active' : ''}`,
                  role: 'separator',
                  'aria-label': '拖动调整模块侧边栏宽度',
                  'aria-orientation': 'vertical',
                  title: '拖动调整侧边栏宽度（双击恢复默认）',
                  onMouseDown: startRailDrag,
                  onDoubleClick: () => {
                    setRailWidth(clampRailWidth(0))
                    saveViewPatch({ railWidth: clampRailWidth(0) })
                  },
                }),
            h(
              'div',
              { className: 'rdw-main' },
              showAdd
                ? h(ModuleDialog, {
                    tables,
                    modules: resolveModules(view, tables),
                    onAdd: addModule,
                    onAddTemplate: addModuleFromTemplate,
                    onApplyTemplate: applyTemplateToModule,
                    onChangeView: changeModuleView,
                    onRemove: removeModule,
                    onClose: () => setShowAdd(false),
                  })
                : activeEntry?.kind === 'overview'
                  ? h(OverviewModule, {
                      overview,
                      loading: overviewLoading,
                      onRefresh: () => loadOverview(true),
                      onOpenTable: openTable,
                      runs,
                      onUpdateRun: updateRun,
                      onAddModule: () => setShowAdd(true),
                      projectDir: state?.settings?.projectDir ?? overview?.projectDir ?? '',
                    })
                  : activeEntry?.kind === 'flow'
                    ? h(FlowModule, { state, tables, expertData, service, onOpenTable: openTable })
                    : activeEntry?.kind === 'docs'
                      ? h(DocsModule, { state, service })
                      : activeEntry?.kind === 'dev'
                    ? h(DevModule, { state, tables, runs, reloadRuns, onOpenTable: openTable, expertData })
                    : activeEntry?.kind === 'experts'
                      ? h(ExpertsModule, { state, reloadState, uiWorkspace, expertData, reloadExperts, service })
                      : activeEntry?.kind === 'skills'
                    ? h(SkillsModule, { state, reloadState, uiWorkspace })
                    : activeEntry?.kind === 'logs'
                    ? h(LogsView, { onClose: () => setActive('overview') })
                    : activeEntry?.seed && !activeEntry?.table
                    ? h(ModuleSetupView, {
                        moduleTitle: activeEntry?.label,
                        onOpenWorkspace: () => setWorkspaceFor(activeEntry?.id),
                        onOpenSource: () => setSourceFor(activeEntry?.id),
                        onAddModule: () => setShowAdd(true),
                        onClose: () => setActive('overview'),
                      })
                    : activeEntry?.kind === 'settings'
                    ? h(GlobalSettingsModule, {
                        state,
                        view,
                        saveViewPatch,
                        reloadState,
                        reloadTables,
                        reloadView,
                        uiWorkspace,
                        onClose: () => setActive('overview'),
                      })
                    : h(TableModule, {
                        // key 里带上「配置好了没」：从设置页回到内容区时重建一次，
                        // 宽度测量才挂得到新出现的容器上（否则窄内容区的详情让位不会生效）。
                        // 再带上「这个模块自己的目录 + 改动次数」：改完模块工作区要重新读 /workspace 与 /requirements，
                        // 否则页面还显示改之前的目录（会误以为改动串到别的模块上了）。
                        key: `${activeEntry?.id}:${state?.configured ? 'ready' : 'setup'}:${state?.settings?.projectDir ?? ''}:${activeEntry?.module?.projectDir ?? ''}:${wsEpoch}`,
                        state,
                        reloadState,
                        settingsOnly: activeEntry?.kind === 'settings',
                        onCloseSettings: activeEntry?.kind === 'settings' ? () => setActive('overview') : undefined,
                        onSavedSettings: async (patch) => {
                          await reloadTables()
                          if (Object.hasOwn(patch, 'baseInput')) {
                            if (activeEntry?.kind === 'settings') setActive('overview')
                            await loadOverview(true)
                          }
                        },
                        uiWorkspace,
                        table: activeEntry?.table,
                        view: sliceForTable(view, activeEntry?.module?.tableKey ?? ''),
                        saveView: (patch) => saveTableSlice(activeEntry?.module?.tableKey ?? '', patch),
                        // 需求1：模块级指令模板存在 view.modules[] 里（不在 table slice），
                        // 所以要传当前模块对象 + 能写全量 modules 的 saveViewPatch + 全量 modules 数组
                        module: activeEntry?.module,
                        saveModules: saveViewPatch,
                        allModules: view?.modules,
                        // 需求3：设置页的「显示飞书文档模块」开关要写全局 view 顶层字段，不能用 table slice 的 saveView
                        saveGlobalView: saveViewPatch,
                        showDocsModule: view?.showDocsModule === true,
                        // WeKnora 知识同步：全局配置（view 顶层 weknoraSync），供 DetailView/设置页读取
                        globalWeknoraSync: view?.weknoraSync,
                        runs,
                        handOff,
                        onUpdateRun: updateRun,
                        onOpenTable: openTable,
                        onAddModule: () => setShowAdd(true),
                        expertData,
                        reloadExperts,
                        service,
                      }),
            ),
          ),
        ),
        h(
          'div',
          {
            key: 'conversation',
            className: 'rdw-chatwrap',
            'aria-label': '原生对话',
            hidden: !showConversation,
            style: { display: showConversation ? 'flex' : 'none', flex: '1 1 38%' },
          },
          showConversation ? (frameActive && conversation ? conversation : h('div', { className: 'rdw-note', style: { padding: 12 } }, '宿主没有提供对话区；可以改成用左侧原来的对话窗口。')) : null,
        ),
        changelogOpen ? h(ChangelogDialog, { data: changelog, current: WORKBENCH_VERSION, onClose: () => setChangelogOpen(false) }) : null,
        sourceFor
          ? h(ModuleSourceDialog, {
              key: sourceFor,
              moduleKey: sourceFor,
              moduleTitle: railModules.find((entry) => entry.id === sourceFor)?.label ?? sourceFor,
              data: sourceDialog,
              onClose: () => {
                setSourceFor('')
                setSourceDialog(null)
              },
              onSaved: async () => {
                await reloadTables()
                await reloadView()
                await loadOverview(true)
              },
              // WeKnora 知识同步（模块级）：本模块配置 + 全局配置（供「从全局初始化」）+ 保存（写 view.modules[].weknoraSync）
              moduleSync: (view?.modules ?? []).find((mod) => mod.key === sourceFor)?.weknoraSync,
              globalSync: view?.weknoraSync,
              onSaveModuleSync: async (sync) => {
                const next = (view?.modules ?? []).map((mod) => (mod.key === sourceFor ? { ...mod, weknoraSync: sync } : mod))
                await saveViewPatch({ modules: next })
                await reloadView()
              },
            })
          : null,
        workspaceFor
          ? h(WorkspaceDialog, {
              key: workspaceFor,
              moduleKey: workspaceFor,
              moduleTitle: railModules.find((entry) => entry.id === workspaceFor)?.label ?? workspaceFor,
              data: workspaceDialog,
              chooseDirectory: pickDirectoryStarting,
              onSave: saveModuleWorkspace,
              onClose: () => {
                setWorkspaceFor('')
                setWorkspaceDialog(null)
              },
            })
          : null,
        workspacePick
          ? h(DirectoryPickerDialog, {
              initialPath: workspacePick.start,
              onPick: (dir) => {
                const resolve = workspacePick.resolve
                setWorkspacePick(null)
                resolve(dir || '')
              },
              onClose: () => {
                const resolve = workspacePick.resolve
                setWorkspacePick(null)
                resolve('')
              },
            })
          : null,
      ])
    }

    /* --------------------------------------------------- 对话输入框里的「＋ 专家」 */

    /**
     * 挂在宿主对话输入框「＋」那一排的入口（slot: conversation.input.left）。
     *
     * 专家/专家团是给「在 DeepSeek Harness 上干活」用的：选一个专家，就是把这轮对话交给
     * 他来理解需求、拆任务、写实现。所以入口放在输入框旁边 —— 选完直接把该专家的开场白
     * 写进输入框（宿主通过 slot 的标准 props 提供 inputActions.insertText，可撤销）；
     * 编辑器拒绝插入时退回复制，绝不吞掉结果。
     *
     * 这里的 ctx.slots 用嵌套 inject + try/catch 拿：宿主没提供 slots 时工作台本体照常可用。
     */
    function ExpertComposerEntry(props) {
      // 输入框入口可独立挂载，不能依赖用户先打开 BusinessPanel 才加载样式。
      ensureStyles()
      const [open, setOpen] = useState(false)
      const [data, setData] = useState(null)
      const [failure, setFailure] = useState('')
      const [status, setStatus] = useState('')
      // 读取状态放在状态序列最后（前面的下标被自测注入依赖，别插在中间）
      const [loading, setLoading] = useState(false)
      const rootRef = useRef(null)
      const inputActions = props?.inputActions
      const sessionId = props?.sessionId

      /**
       * 把「我在哪个会话」上报给工作台本体：宿主的 slot 标准 props 带 sessionId，
       * 而「交给 AI 完善并创建」要把养成指令发进当前对话，就得知道会话是谁。
       * 上报失败无所谓，只是退回「复制指令」那条路。
       */
      const reportSession = () => {
        if (!sessionId) return
        api('/composer/session', { method: 'POST', body: JSON.stringify({ sessionId: String(sessionId) }) }).catch(() => {})
      }

      useEffect(() => {
        reportSession()
        return undefined
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [sessionId])

      // v4.5.5：挂载就先读一次专家。以前只在「点开面板」时才读，第一次点开必然是空列表，
      // 面板就先画出「还没有专家……」——看起来就是「第一次打开展示不对」，等几百毫秒才变对。
      useEffect(() => {
        void load({ force: true })
        return undefined
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [])

      // 工作台里换了专家/专家团（同一个窗口的自定义事件）：按钮上的角色要立刻跟着变。
      useEffect(() => {
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
        const onChanged = () => {
          void load({ force: true })
        }
        window.addEventListener(SETTINGS_EVENT, onChanged)
        return () => window.removeEventListener(SETTINGS_EVENT, onChanged)
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [])

      // 切回窗口时补一次（换了项目目录、或在别处改了设置，回来就是新的）
      useEffect(() => {
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
        const onFocus = () => {
          void load({ force: true })
        }
        window.addEventListener('focus', onFocus)
        return () => window.removeEventListener('focus', onFocus)
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [])

      // 点别处 / 按 Esc 收起面板
      useEffect(() => {
        if (!open || typeof document === 'undefined') return undefined
        const onDown = (event) => {
          if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false)
        }
        const onKey = (event) => {
          if (event.key === 'Escape') setOpen(false)
        }
        document.addEventListener('mousedown', onDown)
        document.addEventListener('keydown', onKey)
        return () => {
          document.removeEventListener('mousedown', onDown)
          document.removeEventListener('keydown', onKey)
        }
      }, [open])

      const load = async (options) => {
        const force = options?.force === true
        setStatus('')
        reportSession()
        // v4.5.5：不再「读过一次就永久缓存」——宿主的对话输入框条目是常驻的，
        // 缓存住的话，工作台里换了专家、或项目目录变了，这里永远显示旧的。
        if (data && !force) return data
        setLoading(true)
        try {
          const next = await api('/experts')
          setData(next)
          return next
        } catch (error) {
          setFailure(`读到专家列表失败：${error.message}`)
          return null
        } finally {
          setLoading(false)
        }
      }

      const toggle = async () => {
        if (open) {
          setOpen(false)
          return
        }
        setFailure('')
        setOpen(true)
        // 每次打开都重读一次：已有列表照旧先显示（不闪空白），读到新的再换。
        await load({ force: true })
      }

      /**
       * 选中一个角色：记进工作台设置，并把开场白送进输入框。
       *
       * v4.5.2 修 bug：原来的实现直接读 pick.displayName —— 点「不用专家（普通交付）」时
       * pick 是 null，这里当场抛 TypeError，整个点击失效（面板关不掉，也没有任何反馈）。
       * 现在「不用专家」走单独分支：只写设置 + 关面板，不去碰开场白和剪贴板。
       */
      const use = async (pick, value) => {
        setFailure('')
        const isNone = !value
        const label = isNone ? '普通交付' : pick?.displayName || pick?.name || pick?.agentId || pick?.id || '专家'
        try {
          await api('/settings', { method: 'POST', body: JSON.stringify({ expert: value }) })
          notifySettingsChanged({ expert: value })
        } catch (error) {
          setFailure(`记下这个选择失败：${error.message}`)
          return
        }
        if (isNone) {
          setStatus('已改为「不用专家（普通交付）」：这轮按工作台默认的开发指令来')
          setOpen(false)
          await load({ force: true })
          return
        }
        const text = expertOpenerText(pick)
        let inserted = false
        if (text && inputActions && typeof inputActions.insertText === 'function' && typeof inputActions.captureInsertion === 'function') {
          try {
            inserted = Boolean(inputActions.insertText(text, inputActions.captureInsertion()))
          } catch {
            inserted = false
          }
        }
        if (inserted) {
          setStatus(`已把《${label}》的开场白写进输入框，接着补一句你的需求就能开工`)
          setOpen(false)
          await load({ force: true })
          return
        }
        // 编辑器没接住（或宿主没给 inputActions）：退回复制，结果不丢。
        try {
          await navigator.clipboard.writeText(text)
          setStatus(`编辑器没接住，已复制《${label}》的开场白，粘贴进输入框即可`)
        } catch {
          setStatus(`编辑器没接住，剪贴板也不可用，请手动复制：${text}`)
        }
        setOpen(false)
        await load({ force: true })
      }

      const selected = String((data?.selected ?? '') || '')
      const experts = data?.experts ?? []
      const teams = data?.teams ?? []
      const current = selected
        ? selected.startsWith('team:')
          ? teams.find((entry) => `team:${entry.id}` === selected)
          : experts.find((entry) => `agent:${entry.agentId}` === selected)
        : null
      const buttonLabel = current ? `＋ 专家 · ${expertLabel(current)}` : '＋ 专家'

      return h(
        'div',
        { className: 'rdw-expert-entry', ref: rootRef },
        h(
          'button',
          {
            type: 'button',
            className: 'rdw-expert-entry-btn',
            'aria-expanded': open ? 'true' : 'false',
            'aria-label': '引入专家或专家团',
            title: '从 AI Native 工作台引入一位专家 / 一个专家团，把这轮对话交给他',
            onClick: toggle,
          },
          buttonLabel,
        ),
        open
          ? h(
              'div',
              { className: 'rdw-expert-pop', role: 'dialog', 'aria-label': '选择专家或专家团' },
              h('div', { className: 'rdw-expert-pop-head' }, '这轮对话交给谁？'),
              h(
                'div',
                { className: 'rdw-expert-pop-body' },
                h(
                  'button',
                  { type: 'button', className: `rdw-expert-option${selected ? '' : ' is-current'}`, onClick: () => use(null, '') },
                  h('span', { className: 'rdw-expert-option-title' }, '不用专家（普通交付）'),
                  h('span', { className: 'rdw-expert-option-note' }, '按工作台默认的开发指令来'),
                ),
                experts.length
                  ? h('div', { className: 'rdw-expert-pop-group' }, `专家（${experts.length}）`)
                  : null,
                ...experts.map((expert) =>
                  h(
                    'button',
                    {
                      key: `a-${expert.agentId}`,
                      type: 'button',
                      className: `rdw-expert-option${selected === `agent:${expert.agentId}` ? ' is-current' : ''}`,
                      onClick: () => use({ ...expert, kind: 'expert' }, `agent:${expert.agentId}`),
                    },
                    h('span', { className: 'rdw-expert-option-title' }, expertLabel(expert)),
                    expert.description ? h('span', { className: 'rdw-expert-option-note' }, expert.description) : null,
                  ),
                ),
                teams.length ? h('div', { className: 'rdw-expert-pop-group' }, `专家团（${teams.length}）`) : null,
                ...teams.map((team) =>
                  h(
                    'button',
                    {
                      key: `t-${team.id}`,
                      type: 'button',
                      className: `rdw-expert-option${selected === `team:${team.id}` ? ' is-current' : ''}`,
                      onClick: () => use({ ...team, kind: 'team' }, `team:${team.id}`),
                    },
                    h('span', { className: 'rdw-expert-option-title' }, team.name),
                    h('span', { className: 'rdw-expert-option-note' }, `${team.members?.length ?? 0} 人 · ${team.profession || ''}`),
                  ),
                ),
                experts.length || teams.length
                  ? null
                  : loading || !data
                    ? h(
                        'div',
                        { className: 'rdw-expert-option-note', style: { padding: '6px 8px' } },
                        '正在读取专家与专家团…',
                      )
                    : h(
                        'div',
                        { className: 'rdw-expert-option-note', style: { padding: '6px 8px' } },
                        '还没有专家。在「AI Native 工作台 · 专家与专家团」里点「＋ 新建专家」写一位，回到这里刷新即可。',
                      ),
              ),
              status ? h('div', { className: 'rdw-expert-pop-foot' }, status) : null,
              failure ? h('div', { className: 'rdw-expert-pop-foot is-error' }, failure) : null,
              h(
                'div',
                { className: 'rdw-expert-pop-foot', style: { display: 'flex', alignItems: 'center', gap: 8 } },
                h('span', { style: { flex: '1 1 auto', minWidth: 0 } }, '选完会直接把开场白写进输入框；也可以点「取消」先不选。'),
                h('button', { type: 'button', className: 'rdw-btn', onClick: () => { setStatus(''); setFailure(''); setOpen(false) } }, '取消'),
              ),
            )
          : null,
      )
    }

    /** 官方 Harness 原生页面 id：主面板（main）与左栏入口（sidebar.panellist）共用。 */
    const PANEL_ID = 'ai-native-workbench'

    /** 左栏入口图标：四个模块方块，和官方面板图标同一套线性风格。 */
    function NativePanelGlyph({ size = 16 } = {}) {
      const side = Number(size) || 16
      return h(
        'svg',
        {
          width: side,
          height: side,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.7,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
        },
        h('rect', { x: 3.5, y: 3.5, width: 7, height: 7, rx: 1.5 }),
        h('rect', { x: 13.5, y: 3.5, width: 7, height: 7, rx: 1.5 }),
        h('rect', { x: 3.5, y: 13.5, width: 7, height: 7, rx: 1.5 }),
        h('rect', { x: 13.5, y: 13.5, width: 7, height: 7, rx: 1.5 }),
      )
    }

    function apply(ctx) {
      const uiWorkspace = typeof ctx.get === 'function' ? ctx.get('uiWorkspace') : undefined
      // 会话服务：工作台靠它把「养专家」的指令发进当前对话（agent 模式）。没有就自动退回复制。
      const sessions = typeof ctx.get === 'function' ? ctx.get('sessions') : undefined
      // 工作区服务（可选）：有它就能先建 workspace 再在指定目录建会话；没有就退回 sessions.create({cwd})。
      // 官方 Harness 不一定提供这个服务，所以必须写成可选，拿不到不影响主流程。
      const workspaces = typeof ctx.get === 'function' ? ctx.get('workspaces') : undefined
      // 对话输入框的「＋ 专家」入口：宿主没有 slots 服务时静默跳过，不影响工作台本体。
      try {
        const registerEntry = (slots) => {
          if (!slots || typeof slots.inject !== 'function' || typeof slots.register !== 'function') return
          slots.inject('conversation.input.left', () =>
            slots.register(
              // order 取小值 = 排在输入框工具栏最左端（对齐 WorkBuddy 的「＋ 专家」位置），
              // 同排其余原生控件一概不动。
              { name: 'conversation.input.left', id: 'rdw-expert-entry', order: 5, label: () => '专家' },
              (entryProps) => h(ExpertComposerEntry, entryProps ?? {}),
            ),
          )
        }
        // 用 ctx.get 取服务：官方 Harness 的 slots 不是本插件的注入依赖，直接读 ctx.slots 会抛
        // 「cannot get property "slots" without inject」。
        const slots = typeof ctx.get === 'function' ? ctx.get('slots') : undefined
        if (slots) registerEntry(slots)
        else if (typeof ctx.inject === 'function') ctx.inject(['slots'], (scoped) => registerEntry(scoped?.slots))
      } catch (error) {
        // 入口挂了也不能拖垮工作台
        if (typeof console !== 'undefined' && console.warn) console.warn('[rdw] 对话输入框专家入口注册失败：', error?.message ?? error)
      }
      // 两种宿主都要支持：
      //  1) DSH Desktop（社区版）：有 desktopWorkbenches 服务，注册后由它的工作台框架挂载；
      //  2) 官方 DeepSeek Harness：没有这个服务，改用原生 main 主面板 + sidebar.panellist 入口，
      //     等价于官方「插件」页的接入方式，不再要求宿主提供工作台座位。
      const descriptor = {
        title: 'AI Native 工作台',
        repository: 'https://github.com/local-dev-workbench/dsh-requirement-dev-workbench',
        description: '把「拿任务 → 开发 → 验收」串成一条流水线：跨多张飞书多维表格看开发任务与进度，拉取飞书文档信息，用专家/专家团跑需求分析 → 代码开发 → 代码评审 → QA 测试，选中本地项目后生成开发指令，并可浏览项目/全局 skill 与开发规范。',
        panelTitle: 'AI Native',
        category: '研发管理',
        icon: '🧠',
        // 自定义整块框架：自己出顶栏、左导航与内容区，右侧可挂宿主原生对话（对齐 SEO/GEO 工作台的布局方式）。
        customFrame: true,
      }

      const desktopHost = typeof ctx.get === 'function' ? ctx.get('desktopWorkbenches') : undefined
      if (desktopHost && typeof desktopHost.register === 'function') {
        ctx.effect(() =>
          desktopHost.register(descriptor, (props) =>
            h(BusinessPanel, {
              ...props,
              service: { ...(props?.service ?? {}), uiWorkspace, desktopWorkbenches: desktopHost, sessions, workspaces },
            }),
          ),
        )
        return
      }

      // 官方 Harness：切回「对话」主面板（工作台页左上角「返回」用它）。
      const leave = () => {
        try {
          const layout = typeof ctx.get === 'function' ? ctx.get('layout') : undefined
          if (layout && typeof layout.selectPanel === 'function') layout.selectPanel(null)
        } catch {
          /* 没有布局服务时只是个无效按钮，不影响页面 */
        }
      }
      const nativeService = {
        uiWorkspace,
        sessions,
        workspaces,
        desktopWorkbenches: {
          leave,
          get active() {
            return true
          },
        },
      }
      // 页面本体：直接把现有 BusinessPanel 铺满主面板；对话区交给宿主的原生对话面板（点「展开对话」切换）。
      const NativePanel = () =>
        h(BusinessPanel, {
          service: nativeService,
          entry: descriptor,
          active: true,
          conversation: null,
          onShowConversation: leave,
        })

      const registerNativePanel = (slots) => {
        if (!slots || typeof slots.inject !== 'function' || typeof slots.register !== 'function') return () => {}
        const disposers = []
        disposers.push(slots.inject('main', () => slots.register({ name: 'main', key: PANEL_ID }, NativePanel)))
        disposers.push(
          slots.inject('sidebar.panellist', () =>
            slots.register(
              { name: 'sidebar.panellist', id: PANEL_ID, order: 20, label: () => descriptor.title },
              NativePanelGlyph,
            ),
          ),
        )
        return () => {
          for (const dispose of disposers.reverse()) {
            try {
              if (typeof dispose === 'function') dispose()
            } catch {
              /* 卸载顺序由宿主决定，单条失败不拖累其余 */
            }
          }
        }
      }

      try {
        ctx.effect(() => {
          let disposeScoped
          let disposeSlots = () => {}
          const slots = typeof ctx.get === 'function' ? ctx.get('slots') : undefined
          if (slots) disposeSlots = registerNativePanel(slots)
          else if (typeof ctx.inject === 'function') {
            disposeScoped = ctx.inject(['slots'], (scoped) => {
              disposeSlots = registerNativePanel(scoped?.slots)
            })
          }
          return () => {
            try {
              if (typeof disposeScoped === 'function') disposeScoped()
            } finally {
              disposeSlots()
            }
          }
        })
      } catch (error) {
        if (typeof console !== 'undefined' && console.warn) console.warn('[rdw] 工作台页面注册失败：', error?.message ?? error)
      }
    }

    return {
      apply,
      // 不再把 desktopWorkbenches 作为硬依赖：官方 DeepSeek Harness 没有这个服务。
      // Desktop 上有它就优先用（apply 里按需检测），没有就走原生 main 面板。
      // sessions 必须声明进 inject，否则 ctx.get('sessions') 返回 undefined，
      // 「发到当前对话 / 确认开工」会报「这个宿主没提供发消息能力」。sessions 是 DSH 核心 client 服务。
      // workspaces 也必须声明：否则 ctx.get('workspaces') 为空，新建的会话是「裸会话」不挂工作区，
      // 工作区列表里看不到它（能发消息但找不到）。workspaces 由 dsh-api-workspace-controller 提供，是核心服务。
      // uiWorkspace 也声明：用于把新建的会话切到前台（openSession），让用户立刻看到。
      // 由 dsh-client-ui-workspace 提供，是核心 UI 服务。
      inject: ['sessions', 'workspaces', 'uiWorkspace'],
      // 自测钩子：给 test/smoke.mjs 直接跑组件函数体与纯函数用；宿主只读 apply/inject，多余的键会被忽略。
      __components: { BusinessPanel, TableModule, OverviewModule, ModuleDialog, ModuleSetupView, ModuleSourceDialog, WorkspaceDialog, DetailView, ChangelogDialog, ViewConfigPanel, SettingsView, GlobalSettingsModule, LogsView, SkillsModule, DevModule, ExpertsModule, ExpertComposerEntry, FlowModule, DocsModule, DirectoryPickerDialog, WeknoraSyncSection },
      __pure: {
        expertLabel,
        resolveModules,
        summarizeBuckets,
        runBadge,
        sliceForTable,
        defaultModules,
        MODULE_TEMPLATES,
        moduleTemplate,
        templateForTableKind,
        templateTables,
        templateTitle,
        templateColumn,
        templateSlice,
        formatTime,
        formatCellValue,
        buildModules,
        matchesFilters,
        applyOverrides,
        defaultListFields,
        clampRailWidth,
        clampDetailWidth,
        clampDetailHeight,
        createDragSession,
        buildInstruction,
        stripAgentTeamsPrefix,
        buildTemplateDraft,
        computeNextModules,
        renderInstructionTemplate,
        expertInstructionLines,
        expertOpenerText,
        expertEnrichmentPrompt,
        promptCurrentSession,
        startTaskInWorkspace,
        runConfirmTask,
        resolveExpertPick,
        recordValue,
        statusTone,
        stageInstruction,
        flowPercentOf,
        flowStageBrief,
        // WeKnora 知识同步纯函数
        DEFAULT_WEKNORA_SYNC,
        DEFAULT_WEKNORA_TEMPLATE,
        DEFAULT_WEKNORA_TAGS,
        WEKNORA_PLACEHOLDERS,
        resolveWeknoraSync,
        resolveWeknoraTemplate,
        resolveWeknoraTags,
        renderSyncTemplate,
        renderWeknoraTags,
        buildWeknoraContext,
        buildSyncTitle,
        buildKnowledgeDoc,
        buildKnowledgeSearchLines,
      },
    }
  },
})

<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#121314">
<title>千千智能家 · 我家的生活提案</title>
<style>
@@css@@
</style>
</head>
<body>
<audio id="narrator" preload="metadata" hidden></audio>
<div id="app">
 <section class="showcase" aria-label="生活场景体验">
  <header class="top">
   <div class="identity">
    <svg width="39" height="39" viewBox="0 0 40 40" fill="none" aria-hidden="true"><g stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"><path d="M3 31V15L20 4l17 11v16l-5 3V18L20 10l-12 8v16l-5-3Z"/><path d="M14 30v-9l6-4 6 4v9l-6 4-6-4Z"/><path d="m14 30 6-4 6 4"/></g></svg>
    <strong>千千智能家</strong><span class="sep"></span><span class="property">@@property@@</span>
   </div>
   <nav class="actions" aria-label="演示工具">
    <button id="voice" aria-pressed="true"></button>
    <button id="audio" class="round" aria-pressed="false"></button>
    <button id="full" class="round"></button>
    <span class="sep"></span>
    <button id="all" class="ghost"><span data-ico="list"></span>设备清单</button>
   </nav>
  </header>
  <div class="composer">
   <form id="prompt"><span data-ico="spark"></span><input id="wish" aria-label="描述生活场景" placeholder="试试说，今天我老婆过生日，餐厅灯光暖一些…" maxlength="240" required autocomplete="off"><button type="submit">立即试演 <span data-ico="arrow"></span></button></form>
   <div class="examples"><button>今天家里来客人了，欢迎一下</button><button>今晚给爱人过生日</button><button>保存场景</button></div>
   <output id="feedback" aria-live="polite"></output>
  </div>
  <main class="content">
   <section class="map" aria-label="2.5D 互动户型图">
    <div class="viewport" id="view">
     <div id="model">
      <img src="@@f1@@" alt="一层空间示意" draggable="false" id="floor1">
      <img src="@@f2@@" alt="二层空间示意" draggable="false" id="floor2" hidden>
      <svg id="overlay" viewBox="0 0 1536 1024" role="group" aria-label="房间分区">
       <defs>
        <filter id="soft" x="-25%" y="-25%" width="150%" height="150%"><feGaussianBlur stdDeviation="10"/></filter>
        <linearGradient id="fold"><stop stop-color="#76614e"/><stop offset=".25" stop-color="#e1c198"/><stop offset=".55" stop-color="#bd976b"/><stop offset=".84" stop-color="#755536"/><stop offset="1" stop-color="#553f2a"/></linearGradient>
        <pattern id="linen" width="81" height="138" patternUnits="userSpaceOnUse"><rect width="81" height="138" fill="url(#fold)"/><image href="@@fabric@@" width="81" height="138" preserveAspectRatio="none"/></pattern>
        <image id="film" href="@@film@@" width="187" height="78" preserveAspectRatio="xMidYMid slice"/>
        <image id="holiday" href="@@holiday@@" width="151" height="68" preserveAspectRatio="xMidYMid slice"/>
        <image id="tvpic" href="@@tvpic@@" width="151" height="68" preserveAspectRatio="xMidYMid slice"/>
        <radialGradient id="gold"><stop stop-color="#ffc983" stop-opacity=".69"/><stop offset="1" stop-color="#ffad4a" stop-opacity="0"/></radialGradient>
        <radialGradient id="blush"><stop stop-color="#ff3022" stop-opacity=".62"/><stop offset="1" stop-color="#fa1500" stop-opacity="0"/></radialGradient>
       </defs>
       <g id="effects"></g><g id="hotspots"></g>
      </svg>
      <div id="markers"></div>
     </div>
    </div>
    <div class="maphead">
     <div class="segment" id="floors" role="group" aria-label="切换楼层">
      <button data-floor="1" aria-pressed="true"><b>1F</b> 一层</button>
      <button data-floor="2" aria-pressed="false"><b>2F</b> 二层</button>
     </div>
     <button class="labelToggle" id="tags" aria-pressed="true"></button>
    </div>
    <div class="tools">
     <div class="caption"><span data-ico="info"></span>@@caption@@</div>
     <div class="zoom">
      <button id="minus" aria-label="缩小" title="缩小" data-ico="minus"></button>
      <button id="reset" aria-label="复位视图" title="复位视图" data-ico="fit"></button>
      <button id="plus" aria-label="放大" title="放大" data-ico="plus"></button>
     </div>
    </div>
   </section>
   <aside class="board" aria-label="场景控制">
    <div class="titleline"><h1 id="subject"></h1><span id="status" role="status"></span></div>
    <p id="intro"></p>
    <div class="player">
     <button class="play" id="play"></button>
     <button class="replay round" id="replay" aria-label="重新播放" title="重新播放" data-ico="replay"></button>
     <input type="range" id="seek" min="0" max="1" step="0.001" value="0" aria-label="场景进度">
     <time id="elapsed">00:00</time><span class="length"> / 00:00</span>
    </div>
    <div class="subhead"><h2>空间联动</h2><button id="spoken" hidden>听完整讲解</button><button id="skip" hidden>跳过介绍 ›</button><span id="index"></span></div>
    <div id="timeline"></div>
    <button class="summary" id="sceneList"></button>
   </aside>
  </main>
  <section class="tray" aria-label="切换生活场景">
   <div class="traytitle"><h2>生活场景</h2><div class="rule"></div><span id="hint">点击场景，体验联动</span></div>
   <div id="cards"></div>
  </section>
 </section>
 <section class="details" id="details" aria-label="场景设备与环境明细">
  <div class="detailhead"><h2 id="detailname"></h2><button id="quote" class="ghost">全屋设备汇总<span data-ico="arrow"></span></button></div>
  <div id="breakdown"></div>
  <p class="note">灯光与设备均为模拟，未接入真实家电。设备按空间去重，数量含单件、成套设备与灯带回路。实际报价需结合户型尺寸、品牌型号、布线与安装条件复核。</p>
 </section>
</div>
<dialog id="drawer" aria-labelledby="sheetname">
 <div class="sheet">
  <div class="sheethead"><h2 id="sheetname"></h2><button class="round" id="close" aria-label="关闭清单" data-ico="close"></button></div>
  <div id="tabs" class="segment"><button data-scope="house">全屋清单</button><button data-scope="scene">当前场景</button><button data-scope="sum">按设备合计</button></div>
  <div id="filters">
   <select aria-label="楼层和空间" id="room"></select>
   <select aria-label="设备系统" id="system"></select>
   <label class="lookup"><span data-ico="search"></span><input type="search" aria-label="搜索设备" placeholder="搜索设备" id="search" maxlength="50"></label>
  </div>
  <div id="totals" aria-live="polite"></div>
  <div id="results"></div>
  <p class="note" id="explain"></p>
  <div class="sheetfoot"><button id="clear">重置筛选</button><button class="ghost" id="export"><span data-ico="export"></span>导出明细 CSV</button></div>
  <small id="downloadMsg" role="status"></small>
 </div>
</dialog>
<div id="message" role="status"></div>
<noscript>此演示需要在浏览器里启用 JavaScript。</noscript>
<script>
'use strict';
@@icons@@
const edition=@@edition@@;
@@intent@@
@@data@@
@@sound@@
@@map@@
const narrations=@@tracks@@;
@@interact@@
@@ui@@
</script>
</body>
</html>

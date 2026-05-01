if (!window.JSZip || !window.ePub) {
  throw new Error("閱讀器核心腳本載入失敗，請確認網路連線後重新整理頁面。");
}

let pdfjsLibPromise = null;

async function getPdfjsLib() {
  if (!pdfjsLibPromise) {
    pdfjsLibPromise = import("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.min.mjs")
      .then((module) => {
        module.GlobalWorkerOptions.workerSrc =
          "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.worker.min.mjs";
        return module;
      });
  }
  return pdfjsLibPromise;
}

const fileInput = document.getElementById("fileInput");
const uploadBtn = document.getElementById("uploadBtn");
const app = document.querySelector(".app");
const topbar = document.getElementById("topbar");
const sourcePanel = document.getElementById("sourcePanel");
const panelToggleBtn = document.getElementById("panelToggleBtn");
const panelToggleIcon = document.getElementById("panelToggleIcon");
const themeToggleBtn = document.getElementById("themeToggleBtn");
const themeIcon = document.getElementById("themeIcon");
const prevBtn = document.getElementById("prevBtn");
const prevBtnBottom = document.getElementById("prevBtnBottom");
const nextBtn = document.getElementById("nextBtn");
const nextBtnBottom = document.getElementById("nextBtnBottom");
const topControls = document.getElementById("topControls");
const bottomControls = document.getElementById("bottomControls");
const zoomSelectTop = document.getElementById("zoomSelectTop");
const zoomSelectBottom = document.getElementById("zoomSelectBottom");
const statusText = document.getElementById("statusText");
const statusTextBottom = document.getElementById("statusTextBottom");
const emptyState = document.getElementById("emptyState");
const viewerWrap = document.getElementById("viewerWrap");
const viewerNavZones = document.getElementById("viewerNavZones");
const viewerPrevZone = document.getElementById("viewerPrevZone");
const viewerNextZone = document.getElementById("viewerNextZone");
const pdfCanvas = document.getElementById("pdfCanvas");
const epubViewer = document.getElementById("epubViewer");
const cbzImage = document.getElementById("cbzImage");
const tocBtnTop = document.getElementById("tocBtnTop");
const tocBtnBottom = document.getElementById("tocBtnBottom");
const tocOverlay = document.getElementById("tocOverlay");
const tocCloseBtn = document.getElementById("tocCloseBtn");
const tocList = document.getElementById("tocList");
const epubSettingsTop = document.getElementById("epubSettingsTop");
const epubSettingsBottom = document.getElementById("epubSettingsBottom");
const indentSelectTop = document.getElementById("indentSelectTop");
const indentSelectBottom = document.getElementById("indentSelectBottom");
const mediaSettingsTop = document.getElementById("mediaSettingsTop");
const mediaSettingsBottom = document.getElementById("mediaSettingsBottom");
const fitSelectTop = document.getElementById("fitSelectTop");
const fitSelectBottom = document.getElementById("fitSelectBottom");

const zoomOptions = [0.2, 0.5, 1, 1.2, 1.5, 2];
let pendingFile = null;
const themeCookieName = "samcomiclib_theme";
const epubSettingsCookieName = "samcomiclib_epub_settings";
const mediaSettingsCookieName = "samcomiclib_media_settings";

const state = {
  type: null,
  zoom: 1,
  hasLoadedBook: false,
  sourcePanelCollapsed: false,
  theme: "light",
  pdf: {
    doc: null,
    page: 1,
    pages: 0
  },
  epub: {
    sections: [],
    index: 0,
    objectUrls: [],
    baseFontPercent: 100,
    currentAnchor: "",
    textIndent: "0"
  },
  cbz: {
    images: [],
    index: 0
  },
  media: {
    fitMode: "fit"
  },
  objectUrl: null,
  toc: [],
  isTocOpen: false
};

function setStatus(text) {
  statusText.textContent = text;
  statusTextBottom.textContent = text;
}

function updateZoomControls() {
  const value = String(state.zoom);
  zoomSelectTop.value = value;
  zoomSelectBottom.value = value;
}

function updateThemeButton() {
  const isDark = state.theme === "dark";
  themeIcon.textContent = isDark ? "☀" : "☾";
  themeToggleBtn.setAttribute("aria-pressed", String(isDark));
  themeToggleBtn.setAttribute("aria-label", isDark ? "切換日間模式" : "切換夜間模式");
  themeToggleBtn.title = isDark ? "切換日間模式" : "切換夜間模式";
}

function setCookie(name, value, days) {
  const expires = new Date(Date.now() + days * 86400000).toUTCString();
  document.cookie = `${name}=${encodeURIComponent(value)}; expires=${expires}; path=/; SameSite=Lax`;
}

function getCookie(name) {
  const prefix = `${name}=`;
  return document.cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length) || "";
}

function applyTheme() {
  const isDark = state.theme === "dark";
  document.body.classList.toggle("theme-dark", isDark);
  setCookie(themeCookieName, state.theme, 365);
  updateThemeButton();

  if (state.type === "epub" && state.epub.sections.length) {
    renderEpubSection();
  }
}

function updateLoadedLayout() {
  app.classList.toggle("book-loaded", state.hasLoadedBook);
  topbar.classList.toggle("hidden", state.hasLoadedBook && state.sourcePanelCollapsed);
  topControls.classList.toggle("hidden", !state.hasLoadedBook);
  bottomControls.classList.toggle("hidden", !state.hasLoadedBook);
  viewerWrap.classList.toggle("hidden", !state.hasLoadedBook);

  const hasToc = state.type === "epub" || state.type === "pdf";
  tocBtnTop.classList.toggle("hidden", !state.hasLoadedBook || !hasToc);
  tocBtnBottom.classList.toggle("hidden", !state.hasLoadedBook || !hasToc);

  const isEpub = state.type === "epub";
  epubSettingsTop.classList.toggle("hidden", !state.hasLoadedBook || !isEpub);
  epubSettingsBottom.classList.toggle("hidden", !state.hasLoadedBook || !isEpub);

  mediaSettingsTop.classList.toggle("hidden", !state.hasLoadedBook);
  mediaSettingsBottom.classList.toggle("hidden", !state.hasLoadedBook);
}

function setSourcePanelCollapsed(collapsed) {
  state.sourcePanelCollapsed = collapsed;
  sourcePanel.classList.toggle("collapsed", collapsed);
  updateLoadedLayout();
  panelToggleBtn.classList.toggle("hidden", !state.hasLoadedBook);
  panelToggleBtn.setAttribute("aria-expanded", String(!collapsed));
  panelToggleIcon.textContent = collapsed ? "📚" : "✕";
  panelToggleBtn.setAttribute("aria-label", collapsed ? "展開書檔來源" : "收起書檔來源");
  panelToggleBtn.title = collapsed ? "展開書檔來源" : "收起書檔來源";
}

function hideAllViewers() {
  document.documentElement.style.removeProperty("--content-shell-width");
  app.style.setProperty("--content-shell-width", "100%");
  viewerWrap.classList.remove("loaded");
  viewerWrap.classList.remove("media-mode");
  viewerWrap.classList.remove("text-mode");
  viewerNavZones.classList.add("hidden");
  pdfCanvas.classList.add("hidden");
  epubViewer.classList.add("hidden");
  cbzImage.classList.add("hidden");
  emptyState.classList.add("hidden");
}

function toggleToc() {
  state.isTocOpen = !state.isTocOpen;
  tocOverlay.classList.toggle("hidden", !state.isTocOpen);
  if (state.isTocOpen) {
    renderTocList();
  }
}

function renderTocList() {
  tocList.innerHTML = "";
  if (!state.toc || !state.toc.length) {
    const li = document.createElement("li");
    li.textContent = "無目錄資料";
    li.style.color = "var(--muted)";
    tocList.appendChild(li);
    return;
  }
  state.toc.forEach((item) => {
    const li = document.createElement("li");
    li.textContent = item.title;
    li.addEventListener("click", () => {
      toggleToc();
      handleTocItemClick(item);
    });
    tocList.appendChild(li);
  });
}

async function handleTocItemClick(item) {
  if (state.type === "pdf") {
    try {
      let dest = item.target;
      if (typeof dest === 'string') {
        dest = await state.pdf.doc.getDestination(dest);
      }
      if (dest && dest.length > 0) {
        const pageIndex = await state.pdf.doc.getPageIndex(dest[0]);
        state.pdf.page = pageIndex + 1;
        void renderPdfPage();
      }
    } catch (e) {
      console.warn("跳轉 PDF 目錄失敗", e);
    }
  } else if (state.type === "epub") {
    const parts = splitHrefParts(item.target);
    const targetIndex = state.epub.sections.findIndex((section) => section.path === parts.path);
    if (targetIndex !== -1) {
      state.epub.index = targetIndex;
      state.epub.currentAnchor = parts.hash;
      renderEpubSection();
    }
  }
}

function showEmpty(text) {
  hideAllViewers();
  emptyState.textContent = text;
  emptyState.classList.remove("hidden");
  state.hasLoadedBook = false;
  updateLoadedLayout();
  setSourcePanelCollapsed(false);
}

function cleanupPrevResources() {
  state.cbz.images.forEach((url) => URL.revokeObjectURL(url));
  state.epub.objectUrls.forEach((url) => URL.revokeObjectURL(url));

  if (state.objectUrl) {
    URL.revokeObjectURL(state.objectUrl);
  }

  state.type = null;
  state.pdf = { doc: null, page: 1, pages: 0 };
  state.epub = { sections: [], index: 0, objectUrls: [], baseFontPercent: 100, currentAnchor: "", textIndent: state.epub.textIndent };
  state.cbz = { images: [], index: 0 };
  state.objectUrl = null;
  state.toc = [];
  if (state.isTocOpen) toggleToc();
}

function resetZoomForNewBook() {
  state.zoom = 1;
  updateZoomControls();
}

function markBookLoaded(mode = "media") {
  state.hasLoadedBook = true;
  updateLoadedLayout();
  viewerWrap.classList.add("loaded");
  viewerWrap.classList.toggle("media-mode", mode === "media");
  viewerWrap.classList.toggle("text-mode", mode === "text");
  viewerNavZones.classList.remove("hidden");
  setSourcePanelCollapsed(true);
  setTimeout(() => scrollToReadingTop(), 50);
}

function centerViewerContent() {
  if (state.type !== "pdf" && state.type !== "cbz") return;
  const horizontalSpace = viewerWrap.scrollWidth - viewerWrap.clientWidth;
  viewerWrap.scrollLeft = horizontalSpace > 0 ? Math.round(horizontalSpace / 2) : 0;
}

function scrollToReadingTop() {
  viewerWrap.scrollTop = 0;
  if (state.hasLoadedBook) {
    let target = viewerWrap;
    if (state.type === 'pdf') target = pdfCanvas;
    else if (state.type === 'epub') target = epubViewer;
    else if (state.type === 'cbz') target = cbzImage;

    setTimeout(() => {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 50);
  } else {
    window.scrollTo({ top: 0, behavior: "auto" });
  }
}

function setContentShellWidth(width) {
  document.querySelector(".app").style.setProperty("--content-shell-width", `${Math.round(width)}px`);
}

function setEpubReaderHeight() {
  const height = window.innerWidth <= 720 ? "62vh" : "72vh";
  document.documentElement.style.setProperty("--epub-reader-height", height);
}

function updateMediaShellWidth() {
  const ww = document.documentElement.clientWidth;
  const paddingLeftRight = ww <= 720 ? 16 : 32;
  const screenMaxWidth = ww <= 720 ? ww - paddingLeftRight : ww * 0.8;
  setContentShellWidth(screenMaxWidth);
  return screenMaxWidth - 2; // viewerWrap has no padding now, only 2px border
}

function fileTypeFromName(name = "") {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) return "pdf";
  if (lower.endsWith(".epub")) return "epub";
  if (lower.endsWith(".zip")) return "cbz";
  if (lower.endsWith(".cbz")) return "cbz";
  return null;
}

function fileTypeFromContentType(contentType = "") {
  const lower = contentType.toLowerCase();
  if (lower.includes("pdf")) return "pdf";
  if (lower.includes("epub")) return "epub";
  if (lower.includes("zip") || lower.includes("cbz")) return "cbz";
  return null;
}

function isImageFileName(name = "") {
  const lower = name.toLowerCase();
  return lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".png") || lower.endsWith(".webp") || lower.endsWith(".gif") || lower.endsWith(".avif");
}

function imageMimeType(name = "") {
  const lower = name.toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".avif")) return "image/avif";
  return "application/octet-stream";
}

function loadImageMetadata(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      resolve({
        url,
        width: image.naturalWidth,
        height: image.naturalHeight
      });
    };
    image.onerror = () => reject(new Error("圖片載入失敗。"));
    image.src = url;
  });
}

function getEpubViewportSize() {
  const wrapWidth = Math.max(320, viewerWrap.clientWidth);
  const baseHeight = window.innerWidth <= 720 ? window.innerHeight * 0.62 : window.innerHeight * 0.72;
  return {
    width: Math.round(wrapWidth * state.zoom),
    height: Math.round(baseHeight * state.zoom)
  };
}

function parseXml(text) {
  return new DOMParser().parseFromString(text, "application/xml");
}

function firstTag(node, tagName) {
  const matches = node.getElementsByTagName(tagName);
  if (matches && matches.length) return matches[0];
  const nsMatches = node.getElementsByTagNameNS("*", tagName);
  return nsMatches && nsMatches.length ? nsMatches[0] : null;
}

function allTags(node, tagName) {
  const matches = node.getElementsByTagName(tagName);
  if (matches && matches.length) return Array.from(matches);
  return Array.from(node.getElementsByTagNameNS("*", tagName));
}

function normalizeZipPath(path) {
  const parts = [];
  path.split("/").forEach((part) => {
    if (!part || part === ".") return;
    if (part === "..") {
      parts.pop();
      return;
    }
    parts.push(part);
  });
  return parts.join("/");
}

function resolveZipPath(basePath, relativePath) {
  if (!relativePath) return basePath;
  if (/^[a-z]+:/i.test(relativePath) || relativePath.startsWith("data:") || relativePath.startsWith("#")) {
    return relativePath;
  }
  const baseDir = basePath.includes("/") ? basePath.slice(0, basePath.lastIndexOf("/") + 1) : "";
  return normalizeZipPath(`${baseDir}${relativePath}`);
}

function splitHrefParts(href) {
  const [pathPart, hashPart = ""] = href.split("#");
  return {
    path: pathPart || "",
    hash: hashPart ? `#${hashPart}` : ""
  };
}

async function blobUrlFromZipEntry(entry, type, objectUrls) {
  const blob = await entry.async("blob");
  const typedBlob = type ? new Blob([blob], { type }) : blob;
  const url = URL.createObjectURL(typedBlob);
  objectUrls.push(url);
  return url;
}

async function buildEpubResourceMap(zip, manifest, objectUrls) {
  const resourceMap = new Map();

  for (const item of manifest) {
    if (item.mediaType.includes("html") || item.mediaType.includes("xhtml")) {
      continue;
    }

    const entry = zip.file(item.path);
    if (!entry) continue;

    if (item.mediaType === "text/css") {
      const cssText = await entry.async("text");
      const processedCss = cssText.replace(/url\(([^)]+)\)/g, (match, rawUrl) => {
        const cleaned = rawUrl.trim().replace(/^['"]|['"]$/g, "");
        const resolved = resolveZipPath(item.path, cleaned);
        return resourceMap.has(resolved) ? `url("${resourceMap.get(resolved)}")` : match;
      });
      const cssBlob = new Blob([processedCss], { type: "text/css" });
      const cssUrl = URL.createObjectURL(cssBlob);
      objectUrls.push(cssUrl);
      resourceMap.set(item.path, cssUrl);
      continue;
    }

    const resourceUrl = await blobUrlFromZipEntry(entry, item.mediaType, objectUrls);
    resourceMap.set(item.path, resourceUrl);
  }

  return resourceMap;
}

function rewriteEpubMarkup(markup, sectionPath, resourceMap) {
  let html = markup;

  html = html.replace(/(src|href)=["']([^"'#]+)["']/gi, (match, attr, value) => {
    const resolved = resolveZipPath(sectionPath, value);
    if (!resourceMap.has(resolved)) return match;
    return `${attr}="${resourceMap.get(resolved)}"`;
  });

  const injectedStyle = `<style>
    html, body {
      margin: 0;
      padding: 0;
      background: transparent;
      color: inherit;
      line-height: 1.7;
      font-size: 100%;
    }
    img, svg {
      max-width: 100%;
      height: auto;
    }
  </style>`;

  if (/<head[^>]*>/i.test(html)) {
    html = html.replace(/<head[^>]*>/i, (headTag) => `${headTag}${injectedStyle}`);
  } else if (/<html[^>]*>/i.test(html)) {
    html = html.replace(/<html[^>]*>/i, (htmlTag) => `${htmlTag}<head>${injectedStyle}</head>`);
  } else {
    html = `<html><head>${injectedStyle}</head><body>${html}</body></html>`;
  }

  const bodyMatch = html.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  return bodyMatch ? bodyMatch[1] : html;
}

async function parseEpubSections(arrayBuffer) {
  const zip = await window.JSZip.loadAsync(arrayBuffer);
  const containerEntry = zip.file("META-INF/container.xml");
  if (!containerEntry) {
    throw new Error("EPUB 缺少 META-INF/container.xml。");
  }

  const containerXml = parseXml(await containerEntry.async("text"));
  const rootfilePath = firstTag(containerXml, "rootfile")?.getAttribute("full-path");
  if (!rootfilePath) {
    throw new Error("EPUB 無法找到 OPF 書籍描述檔。");
  }

  const opfEntry = zip.file(rootfilePath);
  if (!opfEntry) {
    throw new Error("EPUB OPF 檔不存在。");
  }

  const opfXml = parseXml(await opfEntry.async("text"));
  const manifestNode = firstTag(opfXml, "manifest");
  const manifestItems = allTags(manifestNode || opfXml, "item").map((item) => ({
    id: item.getAttribute("id"),
    href: item.getAttribute("href"),
    mediaType: item.getAttribute("media-type") || "application/octet-stream",
    properties: item.getAttribute("properties") || "",
    path: resolveZipPath(rootfilePath, item.getAttribute("href") || "")
  }));

  const manifestById = new Map(manifestItems.map((item) => [item.id, item]));
  const objectUrls = [];
  const resourceMap = await buildEpubResourceMap(zip, manifestItems, objectUrls);
  const sections = [];

  const spineNode = firstTag(opfXml, "spine");
  for (const itemref of allTags(spineNode || opfXml, "itemref")) {
    const manifestItem = manifestById.get(itemref.getAttribute("idref"));
    if (!manifestItem) continue;
    if (!manifestItem.mediaType.includes("html") && !manifestItem.mediaType.includes("xhtml")) continue;

    const sectionEntry = zip.file(manifestItem.path);
    if (!sectionEntry) continue;

    const markup = await sectionEntry.async("text");
    sections.push({
      title: manifestItem.href || `Section ${sections.length + 1}`,
      path: manifestItem.path,
      html: rewriteEpubMarkup(markup, manifestItem.path, resourceMap)
    });
  }

  if (!sections.length) {
    objectUrls.forEach((url) => URL.revokeObjectURL(url));
    throw new Error("EPUB 沒有可顯示的章節內容。");
  }

  let toc = [];
  try {
    const navItem = manifestItems.find(item => item.properties.includes("nav"));
    if (navItem) {
      const navEntry = zip.file(navItem.path);
      if (navEntry) {
        const navText = await navEntry.async("text");
        const navXml = parseXml(navText);
        const navs = allTags(navXml, "nav");
        const tocNav = navs.find(nav => nav.getAttribute("epub:type") === "toc" || nav.getAttribute("role") === "doc-toc") || navs[0];
        if (tocNav) {
          const anchors = allTags(tocNav, "a");
          toc = anchors.map(a => {
            return {
              title: a.textContent.trim() || "未命名章節",
              target: resolveZipPath(navItem.path, a.getAttribute("href") || "")
            };
          }).filter(item => item.target);
        }
      }
    }

    if (!toc.length) {
      const tocId = spineNode?.getAttribute("toc");
      if (tocId) {
        const ncxItem = manifestById.get(tocId);
        if (ncxItem) {
          const ncxEntry = zip.file(ncxItem.path);
          if (ncxEntry) {
            const ncxText = await ncxEntry.async("text");
            const ncxXml = parseXml(ncxText);
            const navMap = firstTag(ncxXml, "navMap");
            if (navMap) {
              const navPoints = allTags(navMap, "navPoint");
              toc = navPoints.map((pt) => {
                const textNode = firstTag(pt, "text");
                const srcNode = firstTag(pt, "content");
                return {
                  title: textNode ? textNode.textContent.trim() : "未命名章節",
                  target: srcNode ? resolveZipPath(ncxItem.path, srcNode.getAttribute("src")) : ""
                };
              }).filter(item => item.target);
            }
          }
        }
      }
    }
  } catch (e) {
    console.warn("解析 EPUB 目錄失敗", e);
  }

  return { sections, objectUrls, toc };
}

function findEpubSectionTarget(rawHref) {
  if (!rawHref) return null;
  if (/^[a-z]+:/i.test(rawHref) || rawHref.startsWith("//") || rawHref.startsWith("data:")) {
    return null;
  }

  const currentSection = state.epub.sections[state.epub.index];
  if (!currentSection) return null;

  if (rawHref.startsWith("#")) {
    return { index: state.epub.index, hash: rawHref };
  }

  const parts = splitHrefParts(rawHref);
  const resolvedPath = resolveZipPath(currentSection.path, parts.path);
  const targetIndex = state.epub.sections.findIndex((section) => section.path === resolvedPath);
  if (targetIndex === -1) {
    return null;
  }

  return { index: targetIndex, hash: parts.hash };
}

function scrollEpubAnchorIntoView(anchor) {
  if (!anchor) return;
  const stage = epubViewer.querySelector(".epub-stage");
  const inner = epubViewer.querySelector(".epub-stage-inner");
  if (!stage || !inner) return;

  const safeId = anchor.slice(1);
  const candidates = Array.from(inner.querySelectorAll("[id], a[name]"));
  const target = candidates.find((node) =>
    node.getAttribute("id") === safeId || node.getAttribute("name") === safeId
  );
  if (target) {
    target.scrollIntoView({ block: "start" });
  }
}

function renderEpubSection() {
  const section = state.epub.sections[state.epub.index];
  if (!section) return;

  const viewport = getEpubViewportSize();
  epubViewer.style.width = `${viewport.width}px`;
  epubViewer.style.height = `${viewport.height}px`;
  const ink = getComputedStyle(document.body).getPropertyValue("--ink").trim();
  const innerStyle = "box-sizing: border-box; padding: 32px 20px;";
  
  epubViewer.innerHTML = `
    <div class="epub-stage" style="height: 100%; overflow: auto; color: ${ink};">
      <div class="epub-stage-inner" style="font-size: ${Math.round(state.zoom * state.epub.baseFontPercent)}%; ${innerStyle}">
        <style>
          .epub-stage-inner p { text-indent: ${state.epub.textIndent}; }
        </style>
        ${section.html}
      </div>
    </div>
  `;

  const stage = epubViewer.querySelector(".epub-stage");
  const inner = epubViewer.querySelector(".epub-stage-inner");
  if (stage && inner) {
    const readingAreaWidth = Math.max(320, viewport.width - 40);

    inner.querySelectorAll("img").forEach(img => {
      if (state.media.fitMode === "original") {
        img.style.maxWidth = "none";
      } else {
        img.style.maxWidth = "100%";
      }
      img.style.height = "auto";
      img.onload = () => {
        const nw = img.naturalWidth;
        if (nw > 0) {
          if (state.media.fitMode === "original") {
            img.style.width = `${nw}px`;
          } else {
            if (nw < readingAreaWidth) {
              img.style.width = `${(nw / readingAreaWidth) * 100}%`;
            } else {
              img.style.width = "100%";
            }
          }
        }
      };
      if (img.complete && img.naturalWidth) img.onload();
    });

    inner.querySelectorAll("svg").forEach(svg => {
      if (state.media.fitMode === "original") {
        svg.style.maxWidth = "none";
      } else {
        svg.style.maxWidth = "100%";
      }
      svg.style.height = "auto";
      const viewBox = svg.getAttribute("viewBox");
      if (viewBox) {
        const [, , w] = viewBox.split(/\s+/).map(Number);
        if (w > 0) {
          if (state.media.fitMode === "original") {
            svg.style.width = `${w}px`;
          } else {
            if (w < readingAreaWidth) {
              svg.style.width = `${(w / readingAreaWidth) * 100}%`;
            } else {
              svg.style.width = "100%";
            }
          }
        }
      }
    });

    inner.querySelectorAll("a[href]").forEach((link) => {
      link.addEventListener("click", (event) => {
        const href = link.getAttribute("href") || "";
        event.preventDefault();
        const target = findEpubSectionTarget(href);
        if (!target) {
          setStatus(`EPUB：已忽略外部連結 ${href}`);
          return;
        }

        state.epub.index = target.index;
        state.epub.currentAnchor = target.hash;
        renderEpubSection();
      });
    });
  }

  if (state.epub.currentAnchor) {
    scrollEpubAnchorIntoView(state.epub.currentAnchor);
    state.epub.currentAnchor = "";
  } else {
    const stageElement = epubViewer.querySelector(".epub-stage");
    if (stageElement) {
      stageElement.scrollTop = 0;
      stageElement.scrollLeft = 0;
    }
  }

  setStatus(`EPUB：第 ${state.epub.index + 1} / ${state.epub.sections.length} 節 | 縮放 ${Math.round(state.zoom * 100)}%`);
}

function scrollReadingVertically(direction) {
  if (state.type !== "epub" && state.type !== "pdf") return;
  const epubStage = epubViewer.querySelector(".epub-stage");
  const target = state.type === "epub" && epubStage ? epubStage : viewerWrap;
  const delta = Math.max(120, Math.round(target.clientHeight * 0.8));
  target.scrollBy({ top: direction * delta, behavior: "auto" });
}

async function renderPdfPage() {
  const { doc, page } = state.pdf;
  if (!doc) return;

  const pdfPage = await doc.getPage(page);
  const readingAreaWidth = updateMediaShellWidth();
  
  const originalViewport = pdfPage.getViewport({ scale: 1 });
  let baseScale = 1;
  if (state.media.fitMode === "fit" && originalViewport.width > readingAreaWidth) {
    baseScale = readingAreaWidth / originalViewport.width;
  }
  
  const finalScale = baseScale * state.zoom;
  const viewport = pdfPage.getViewport({ scale: finalScale });

  const ctx = pdfCanvas.getContext("2d");
  pdfCanvas.width = viewport.width;
  pdfCanvas.height = viewport.height;
  await pdfPage.render({ canvasContext: ctx, viewport }).promise;
  
  centerViewerContent();
  setStatus(`PDF：第 ${state.pdf.page} / ${state.pdf.pages} 頁 | 縮放 ${Math.round(state.zoom * 100)}%`);
}

function renderCbzPage() {
  if (!state.cbz.images.length) return;
  const currentImage = state.cbz.images[state.cbz.index];
  cbzImage.src = currentImage.url;
  
  const readingAreaWidth = updateMediaShellWidth();
  let baseScale = 1;
  if (state.media.fitMode === "fit" && currentImage.width > readingAreaWidth) {
    baseScale = readingAreaWidth / currentImage.width;
  }
  
  const finalScale = baseScale * state.zoom;
  const scaledWidth = Math.round(currentImage.width * finalScale);
  const scaledHeight = Math.round(currentImage.height * finalScale);
  
  cbzImage.style.width = `${scaledWidth}px`;
  cbzImage.style.height = `${scaledHeight}px`;
  cbzImage.style.transform = "none";
  
  centerViewerContent();
  setStatus(`CBZ：第 ${state.cbz.index + 1} / ${state.cbz.images.length} 頁 | 縮放 ${Math.round(state.zoom * 100)}%`);
}

function applyZoom(shouldRenderPdf = true) {
  updateZoomControls();

  if (state.type === "pdf" && shouldRenderPdf) {
    void renderPdfPage();
    return;
  }

  if (state.type === "cbz") {
    renderCbzPage();
    return;
  }

  if (state.type === "epub" && state.epub.sections.length) {
    updateMediaShellWidth();
    renderEpubSection();
  }
}

async function openPdf(arrayBuffer) {
  cleanupPrevResources();
  resetZoomForNewBook();
  hideAllViewers();
  state.type = "pdf";
  pdfCanvas.classList.remove("hidden");
  setStatus("PDF 載入中...");

  const pdfjsLib = await getPdfjsLib();
  const doc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  state.pdf.doc = doc;
  state.pdf.pages = doc.numPages;
  state.pdf.page = 1;
  
  try {
    const outline = await doc.getOutline();
    if (outline) {
      function flattenOutline(items) {
        let flat = [];
        for (const item of items) {
          flat.push({ title: item.title, target: item.dest });
          if (item.items && item.items.length) {
            flat = flat.concat(flattenOutline(item.items));
          }
        }
        return flat;
      }
      state.toc = flattenOutline(outline);
    } else {
      state.toc = [];
    }
  } catch (e) {
    console.warn("解析 PDF 目錄失敗", e);
    state.toc = [];
  }

  await renderPdfPage();
  markBookLoaded("media");
}

async function openEpub(data) {
  cleanupPrevResources();
  resetZoomForNewBook();
  hideAllViewers();
  state.type = "epub";
  epubViewer.classList.remove("hidden");
  setStatus("EPUB 載入中...");
  setEpubReaderHeight();

  const epubData = data instanceof Blob ? await data.arrayBuffer() : data;
  const parsed = await parseEpubSections(epubData);
  state.epub.sections = parsed.sections;
  state.epub.objectUrls = parsed.objectUrls;
  state.toc = parsed.toc || [];
  state.epub.index = 0;
  state.epub.currentAnchor = "";
  
  markBookLoaded("text");
  
  applyTheme();
  applyZoom(false);
}

async function openCbz(arrayBuffer) {
  cleanupPrevResources();
  resetZoomForNewBook();
  hideAllViewers();
  state.type = "cbz";
  cbzImage.classList.remove("hidden");
  setStatus("ZIP / CBZ 載入中...");

  const zip = await window.JSZip.loadAsync(arrayBuffer);
  const imageEntries = Object.keys(zip.files)
    .filter((fileName) => !zip.files[fileName].dir && isImageFileName(fileName))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));

  if (!imageEntries.length) {
    throw new Error("ZIP / CBZ 內未找到可顯示的圖片檔。");
  }

  const images = [];
  for (const entry of imageEntries) {
    const bytes = await zip.files[entry].async("uint8array");
    const blob = new Blob([bytes], { type: imageMimeType(entry) });
    const url = URL.createObjectURL(blob);
    images.push(await loadImageMetadata(url));
  }

  state.cbz.images = images;
  state.cbz.index = 0;
  renderCbzPage();
  markBookLoaded("media");
}

async function openByType(type, payload) {
  if (type === "pdf") {
    if (payload instanceof Blob) {
      await openPdf(await payload.arrayBuffer());
      return;
    }
    await openPdf(payload);
    return;
  }

  if (type === "epub") {
    if (payload instanceof Blob) {
      await openEpub(payload);
      return;
    }
    await openEpub(payload);
    return;
  }

  if (type === "cbz") {
    if (payload instanceof Blob) {
      await openCbz(await payload.arrayBuffer());
      return;
    }
    await openCbz(payload);
    return;
  }

  throw new Error("僅支援 PDF / EPUB / CBZ / ZIP。");
}

async function handleLocalFile(file) {
  if (!file) return;

  const type = fileTypeFromName(file.name) || fileTypeFromContentType(file.type);
  if (!type) {
    showEmpty("不支援的檔案類型，請使用 PDF / EPUB / CBZ / ZIP。");
    setStatus("載入失敗");
    return;
  }

  try {
    setStatus(`載入中：${file.name}`);
    if (type === "epub") {
      await openByType(type, file);
    } else {
      await openByType(type, await file.arrayBuffer());
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    showEmpty(`載入失敗：${message}`);
    setStatus(`載入失敗：${message}`);
  }
}


function prevPage() {
  if (state.type === "pdf" && state.pdf.page > 1) {
    state.pdf.page -= 1;
    scrollToReadingTop();
    void renderPdfPage();
    return;
  }

  if (state.type === "epub" && state.epub.sections.length) {
    scrollToReadingTop();
    if (state.epub.index > 0) {
      state.epub.index -= 1;
      state.epub.currentAnchor = "";
      renderEpubSection();
    }
    return;
  }

  if (state.type === "cbz" && state.cbz.index > 0) {
    state.cbz.index -= 1;
    scrollToReadingTop();
    renderCbzPage();
  }
}

function nextPage() {
  if (state.type === "pdf" && state.pdf.page < state.pdf.pages) {
    state.pdf.page += 1;
    scrollToReadingTop();
    void renderPdfPage();
    return;
  }

  if (state.type === "epub" && state.epub.sections.length) {
    scrollToReadingTop();
    if (state.epub.index < state.epub.sections.length - 1) {
      state.epub.index += 1;
      state.epub.currentAnchor = "";
      renderEpubSection();
    }
    return;
  }

  if (state.type === "cbz" && state.cbz.index < state.cbz.images.length - 1) {
    state.cbz.index += 1;
    scrollToReadingTop();
    renderCbzPage();
  }
}

function setZoom(value) {
  const zoomValue = Number(value);
  if (!zoomOptions.includes(zoomValue)) return;
  state.zoom = zoomValue;
  applyZoom();
}

fileInput.addEventListener("change", (e) => {
  pendingFile = e.target.files?.[0] || null;
  if (pendingFile) {
    setStatus(`已選擇檔案：${pendingFile.name}，請點「上傳檔案」`);
  } else {
    setStatus("尚未載入任何內容");
  }
});

uploadBtn.addEventListener("click", () => {
  if (!pendingFile) {
    setStatus("請先選擇檔案");
    return;
  }
  void handleLocalFile(pendingFile);
});


panelToggleBtn.addEventListener("click", () => {
  window.scrollTo({ top: 0, behavior: "auto" });
  setSourcePanelCollapsed(!state.sourcePanelCollapsed);
});

themeToggleBtn.addEventListener("click", () => {
  state.theme = state.theme === "dark" ? "light" : "dark";
  applyTheme();
});

zoomSelectTop.addEventListener("change", (e) => {
  setZoom(e.target.value);
});

zoomSelectBottom.addEventListener("change", (e) => {
  setZoom(e.target.value);
});

prevBtn.addEventListener("click", prevPage);
prevBtnBottom.addEventListener("click", prevPage);
nextBtn.addEventListener("click", nextPage);
nextBtnBottom.addEventListener("click", nextPage);
viewerPrevZone.addEventListener("click", prevPage);
viewerNextZone.addEventListener("click", nextPage);

tocBtnTop.addEventListener("click", toggleToc);
tocBtnBottom.addEventListener("click", toggleToc);
tocCloseBtn.addEventListener("click", () => {
  if (state.isTocOpen) toggleToc();
});

function handleEpubSettingChange() {
  state.epub.textIndent = indentSelectTop.value;
  indentSelectBottom.value = state.epub.textIndent;
  
  const settingsStr = JSON.stringify({
    textIndent: state.epub.textIndent
  });
  setCookie(epubSettingsCookieName, settingsStr, 365);
  
  if (state.type === "epub" && state.epub.sections.length) {
    renderEpubSection();
  }
}

function handleMediaSettingChange() {
  state.media.fitMode = fitSelectTop.value;
  setCookie(mediaSettingsCookieName, JSON.stringify(state.media), 365);
  applyZoom();
}
fitSelectTop.addEventListener("change", handleMediaSettingChange);
fitSelectBottom.addEventListener("change", (e) => {
  fitSelectTop.value = e.target.value;
  handleMediaSettingChange();
});

indentSelectTop.addEventListener("change", handleEpubSettingChange);
indentSelectBottom.addEventListener("change", (e) => {
  indentSelectTop.value = e.target.value;
  handleEpubSettingChange();
});

window.addEventListener("beforeunload", cleanupPrevResources);
window.addEventListener("resize", () => {
  if (state.type === "pdf" || state.type === "cbz") {
    applyZoom();
    return;
  }
  if (state.type === "epub" && state.epub.sections.length) {
    setEpubReaderHeight();
    applyZoom(false);
  }
});

// Removed wheel listener for vertical-rl scrolling

window.addEventListener("keydown", (event) => {
  const target = event.target;
  const isTypingTarget =
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement;

  if (isTypingTarget) return;

  if (state.isTocOpen) {
    if (event.key === "ArrowUp") {
      event.preventDefault();
      tocList.scrollBy({ top: -60, behavior: "auto" });
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      tocList.scrollBy({ top: 60, behavior: "auto" });
    }
    if (event.key === "Escape") {
      event.preventDefault();
      toggleToc();
    }
    return;
  }

  if (event.key === "ArrowLeft") {
    event.preventDefault();
    prevPage();
  }

  if (event.key === "ArrowRight") {
    event.preventDefault();
    nextPage();
  }

  if (event.key === "ArrowUp") {
    if (state.type === "epub" || state.type === "pdf") {
      event.preventDefault();
      scrollReadingVertically(-1);
    }
  }

  if (event.key === "ArrowDown") {
    if (state.type === "epub" || state.type === "pdf") {
      event.preventDefault();
      scrollReadingVertically(1);
    }
  }
});

updateZoomControls();
setEpubReaderHeight();
const savedTheme = getCookie(themeCookieName);
if (savedTheme === "dark" || savedTheme === "light") {
  state.theme = savedTheme;
}

try {
  const savedEpubSettings = getCookie(epubSettingsCookieName);
  if (savedEpubSettings) {
    const parsed = JSON.parse(decodeURIComponent(savedEpubSettings));
    if (parsed.textIndent) state.epub.textIndent = parsed.textIndent;
    
    indentSelectTop.value = state.epub.textIndent;
    indentSelectBottom.value = state.epub.textIndent;
  }
} catch (e) {
  console.warn("無法讀取 EPUB 設定 Cookie", e);
}

try {
  const savedMediaSettings = getCookie(mediaSettingsCookieName);
  if (savedMediaSettings) {
    const parsed = JSON.parse(decodeURIComponent(savedMediaSettings));
    if (parsed.fitMode) state.media.fitMode = parsed.fitMode;
    
    fitSelectTop.value = state.media.fitMode;
    fitSelectBottom.value = state.media.fitMode;
  }
} catch (e) {
  console.warn("無法讀取 Media 設定 Cookie", e);
}

applyTheme();
showEmpty("請上傳檔案，或貼上網址後點「載入網址」。");

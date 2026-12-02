(function () {
  "use strict";

  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  var live = document.getElementById("live");
  var announceTimer = 0;

  function announce(message) {
    if (!live) return;
    window.clearTimeout(announceTimer);
    live.textContent = "";
    announceTimer = window.setTimeout(function () {
      live.textContent = message;
    }, 40);
  }

  /* ---------- Theme ---------- */

  var root = document.documentElement;
  var themeToggle = document.getElementById("theme-toggle");
  var themeColor = document.getElementById("theme-color");
  var systemDark = window.matchMedia("(prefers-color-scheme: dark)");

  function currentTheme() {
    return root.dataset.theme || (systemDark.matches ? "dark" : "light");
  }

  function applyThemeLabel() {
    if (!themeToggle) return;
    var isDark = currentTheme() === "dark";
    var label = isDark ? "切换到浅色模式" : "切换到深色模式";
    themeToggle.setAttribute("aria-label", label);
    themeToggle.title = label;
    if (themeColor) themeColor.setAttribute("content", isDark ? "#151819" : "#f6f4ee");
  }

  if (themeToggle) {
    themeToggle.addEventListener("click", function () {
      var next = currentTheme() === "dark" ? "light" : "dark";
      root.dataset.theme = next;
      try {
        localStorage.setItem("mdreader-theme", next);
      } catch (error) {
        /* Ignore unavailable storage. */
      }
      applyThemeLabel();
      announce(next === "dark" ? "已切换到深色模式" : "已切换到浅色模式");
    });
  }

  applyThemeLabel();

  if (systemDark.addEventListener) {
    systemDark.addEventListener("change", function () {
      if (!root.dataset.theme) applyThemeLabel();
    });
  }

  /* ---------- Header ---------- */

  var header = document.getElementById("site-header");
  var navToggle = document.getElementById("nav-toggle");
  var nav = document.getElementById("site-nav");

  function onScroll() {
    if (!header) return;
    header.classList.toggle("is-scrolled", window.scrollY > 8);
  }

  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  function closeNav(focusButton) {
    if (!header || !navToggle) return;
    header.classList.remove("nav-open");
    navToggle.setAttribute("aria-expanded", "false");
    navToggle.setAttribute("aria-label", "打开导航菜单");
    if (focusButton) navToggle.focus();
  }

  if (navToggle && nav && header) {
    navToggle.addEventListener("click", function () {
      var open = navToggle.getAttribute("aria-expanded") === "true";
      header.classList.toggle("nav-open", !open);
      navToggle.setAttribute("aria-expanded", String(!open));
      navToggle.setAttribute("aria-label", open ? "打开导航菜单" : "关闭导航菜单");
    });

    nav.addEventListener("click", function (event) {
      if (event.target.closest("a")) closeNav(false);
    });

    document.addEventListener("click", function (event) {
      if (!header.classList.contains("nav-open")) return;
      if (!header.contains(event.target)) closeNav(false);
    });

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && header.classList.contains("nav-open")) {
        closeNav(true);
      }
    });

    window.addEventListener("resize", function () {
      if (window.innerWidth > 900) closeNav(false);
    });
  }

  /* ---------- Active navigation ---------- */

  var navLinks = Array.prototype.slice.call(
    document.querySelectorAll("#site-nav a[data-nav]")
  );
  var navSections = navLinks
    .map(function (link) {
      return document.getElementById(link.dataset.nav);
    })
    .filter(Boolean);

  if ("IntersectionObserver" in window && navSections.length > 0) {
    var navObserver = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          var id = entry.target.id;
          navLinks.forEach(function (link) {
            if (link.dataset.nav === id) link.setAttribute("aria-current", "true");
            else link.removeAttribute("aria-current");
          });
        });
      },
      { rootMargin: "-30% 0px -55% 0px", threshold: 0 }
    );

    navSections.forEach(function (section) {
      navObserver.observe(section);
    });
  }

  /* ---------- Reveal on scroll ---------- */

  var reveals = Array.prototype.slice.call(document.querySelectorAll(".reveal"));
  var armed = [];

  if (!reduceMotion.matches) {
    reveals.forEach(function (element) {
      var rect = element.getBoundingClientRect();
      if (rect.top > window.innerHeight * 0.94) {
        element.classList.add("is-armed");
        armed.push(element);
      }
    });
  }

  if (armed.length > 0 && "IntersectionObserver" in window) {
    var revealObserver = new IntersectionObserver(
      function (entries, observer) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }
    );

    armed.forEach(function (element) {
      revealObserver.observe(element);
    });
  } else {
    armed.forEach(function (element) {
      element.classList.add("is-visible");
    });
  }

  if (armed.length > 0) {
    var revealVisible = function () {
      var pending = [];
      armed.forEach(function (element) {
        if (element.classList.contains("is-visible")) return;
        var rect = element.getBoundingClientRect();
        if (rect.top < window.innerHeight * 0.96 && rect.bottom > 0) {
          pending.push(element);
        }
      });
      pending.forEach(function (element) {
        element.classList.add("is-visible");
      });
    };

    window.addEventListener("scroll", revealVisible, { passive: true });
    window.addEventListener("resize", revealVisible);
    window.setTimeout(revealVisible, 900);
  }

  /* ---------- Interactive demo ---------- */

  var demo = document.getElementById("demo");

  if (demo) {
    var sheet = document.getElementById("demo-sheet");
    var content = document.getElementById("demo-sheet-content");
    var docTitle = document.getElementById("demo-doc-title");
    var docPath = document.getElementById("demo-doc-path");
    var findToggle = document.getElementById("demo-find-toggle");
    var findbar = document.getElementById("demo-findbar");
    var findInput = document.getElementById("demo-find-input");
    var findStatus = document.getElementById("demo-find-status");
    var findPrev = document.getElementById("demo-find-prev");
    var findNext = document.getElementById("demo-find-next");
    var findClose = document.getElementById("demo-find-close");
    var docButtons = Array.prototype.slice.call(
      demo.querySelectorAll("[data-doc]")
    );

    var initialHtml = content.innerHTML;
    var currentDoc = "order";
    var hits = [];
    var activeHit = -1;
    var searchTimer = 0;

    var docs = {
      order: { title: "阅读的秩序", path: "产品笔记 / 阅读的秩序.md" },
      save: { title: "一次保存的旅程", path: "产品笔记 / 一次保存的旅程.md" },
      readonly: {
        title: "为什么默认只读",
        path: "产品笔记 / 为什么默认只读.md",
      },
      paper: { title: "纸与玉", path: "设计系统 / 纸与玉.md" },
      dark: { title: "深色模式", path: "设计系统 / 深色模式.md" },
      release: { title: "v0.1.0", path: "发布记录 / v0.1.0.md" },
    };

    function sourceFor(id) {
      if (id === "order") return initialHtml;
      var template = document.getElementById("doc-" + id);
      return template ? template.innerHTML : "";
    }

    function updateFindUI() {
      var query = findInput.value.trim();
      var total = hits.length;

      if (!query) {
        findStatus.textContent = "输入以查找";
      } else if (total === 0) {
        findStatus.textContent = "没有匹配";
      } else {
        findStatus.textContent = activeHit + 1 + " / " + total;
      }

      findPrev.disabled = total === 0;
      findNext.disabled = total === 0;

      hits.forEach(function (hit, index) {
        hit.classList.toggle("is-active", index === activeHit);
      });
    }

    function scrollToActiveHit() {
      var hit = hits[activeHit];
      if (!hit) return;

      var sheetBox = sheet.getBoundingClientRect();
      var hitBox = hit.getBoundingClientRect();
      var target =
        sheet.scrollTop +
        (hitBox.top - sheetBox.top) -
        sheet.clientHeight / 2 +
        hitBox.height / 2;

      sheet.scrollTo({
        top: Math.max(0, target),
        behavior: reduceMotion.matches ? "auto" : "smooth",
      });
    }

    function highlightMatches(query) {
      if (!query) return [];

      var lowerQuery = query.toLocaleLowerCase();
      var walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT, {
        acceptNode: function (node) {
          if (!node.nodeValue || !node.nodeValue.trim()) {
            return NodeFilter.FILTER_REJECT;
          }
          if (
            node.parentElement &&
            node.parentElement.closest(".demo-hit")
          ) {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        },
      });

      var textNodes = [];
      var node;
      while ((node = walker.nextNode())) textNodes.push(node);

      var found = [];

      textNodes.forEach(function (textNode) {
        var text = textNode.nodeValue;
        var haystack = text.toLocaleLowerCase();
        var index = haystack.indexOf(lowerQuery);
        if (index === -1) return;

        var fragment = document.createDocumentFragment();
        var cursor = 0;

        while (index !== -1 && found.length < 300) {
          if (index > cursor) {
            fragment.appendChild(document.createTextNode(text.slice(cursor, index)));
          }
          var mark = document.createElement("span");
          mark.className = "demo-hit";
          mark.textContent = text.slice(index, index + query.length);
          fragment.appendChild(mark);
          found.push(mark);
          cursor = index + query.length;
          index = haystack.indexOf(lowerQuery, cursor);
        }

        if (cursor < text.length) {
          fragment.appendChild(document.createTextNode(text.slice(cursor)));
        }

        textNode.parentNode.replaceChild(fragment, textNode);
      });

      return found;
    }

    function runSearch() {
      var query = findInput.value.trim();
      content.innerHTML = sourceFor(currentDoc);
      hits = highlightMatches(query);
      activeHit = hits.length > 0 ? 0 : -1;
      updateFindUI();
      if (activeHit >= 0) scrollToActiveHit();
      else sheet.scrollTop = 0;
    }

    function moveHit(delta) {
      if (hits.length === 0) return;
      activeHit = (activeHit + delta + hits.length) % hits.length;
      updateFindUI();
      scrollToActiveHit();
    }

    function openFind() {
      if (!findbar.hidden) {
        findInput.focus();
        return;
      }
      findbar.hidden = false;
      findToggle.setAttribute("aria-expanded", "true");
      findInput.focus();
      if (findInput.value.trim()) runSearch();
    }

    function closeFind() {
      if (findbar.hidden) return;
      findbar.hidden = true;
      findToggle.setAttribute("aria-expanded", "false");
      window.clearTimeout(searchTimer);
      content.innerHTML = sourceFor(currentDoc);
      hits = [];
      activeHit = -1;
      updateFindUI();
      findToggle.focus();
    }

    function renderDoc(id, announceChange) {
      var meta = docs[id];
      if (!meta) return;

      currentDoc = id;
      docTitle.textContent = meta.title;
      docPath.textContent = meta.path;

      docButtons.forEach(function (button) {
        var active = button.dataset.doc === id;
        button.classList.toggle("is-active", active);
        if (active) button.setAttribute("aria-current", "page");
        else button.removeAttribute("aria-current");
      });

      if (!findbar.hidden && findInput.value.trim()) {
        runSearch();
      } else {
        content.innerHTML = sourceFor(id);
        hits = [];
        activeHit = -1;
        updateFindUI();
        sheet.scrollTop = 0;
      }

      if (announceChange !== false) {
        announce("已打开演示文档：" + meta.title);
      }
    }

    docButtons.forEach(function (button) {
      button.addEventListener("click", function () {
        if (button.dataset.doc === currentDoc) return;
        renderDoc(button.dataset.doc, true);
      });
    });

    Array.prototype.slice
      .call(demo.querySelectorAll(".demo-folder-btn"))
      .forEach(function (button) {
        var list = document.getElementById(button.getAttribute("aria-controls"));
        if (!list) return;
        list.hidden = button.getAttribute("aria-expanded") !== "true";
        button.addEventListener("click", function () {
          var expanded = button.getAttribute("aria-expanded") === "true";
          button.setAttribute("aria-expanded", String(!expanded));
          list.hidden = expanded;
        });
      });

    findToggle.addEventListener("click", function () {
      if (findbar.hidden) openFind();
      else closeFind();
    });

    findInput.addEventListener("input", function () {
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(runSearch, 80);
    });

    findInput.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        moveHit(event.shiftKey ? -1 : 1);
      } else if (event.key === "Escape") {
        event.preventDefault();
        closeFind();
      }
    });

    findPrev.addEventListener("click", function () {
      moveHit(-1);
    });

    findNext.addEventListener("click", function () {
      moveHit(1);
    });

    findClose.addEventListener("click", closeFind);

    demo.addEventListener("keydown", function (event) {
      var withModifier = event.ctrlKey || event.metaKey;
      if (withModifier && event.key.toLowerCase() === "f") {
        event.preventDefault();
        openFind();
      } else if (event.key === "Escape" && !findbar.hidden) {
        event.preventDefault();
        closeFind();
      }
    });

    updateFindUI();
  }

  /* ---------- Copy buttons ---------- */

  var copyTimers = new WeakMap();

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }

    return new Promise(function (resolve, reject) {
      var area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.top = "-1000px";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();

      var copied = false;
      try {
        copied = document.execCommand("copy");
      } catch (error) {
        copied = false;
      }

      document.body.removeChild(area);
      if (copied) resolve();
      else reject(new Error("copy failed"));
    });
  }

  Array.prototype.slice
    .call(document.querySelectorAll(".copy-btn"))
    .forEach(function (button) {
      button.addEventListener("click", function () {
        var card = button.closest(".code-card");
        var code = card ? card.querySelector("code") : null;
        var text = button.dataset.copy || (code ? code.textContent : "");
        if (!text) return;

        var label = button.querySelector("span");
        if (label && !button.dataset.originalLabel) {
          button.dataset.originalLabel = label.textContent;
        }
        var originalLabel = button.dataset.originalLabel || "复制";

        copyText(text)
          .then(function () {
            button.classList.add("is-copied");
            if (label) label.textContent = "已复制";
            announce("已复制到剪贴板");
            button.focus({ preventScroll: true });

            window.clearTimeout(copyTimers.get(button));
            copyTimers.set(
              button,
              window.setTimeout(function () {
                button.classList.remove("is-copied");
                if (label) label.textContent = originalLabel;
              }, 1800)
            );
          })
          .catch(function () {
            announce("复制失败，请手动选择文本");
          });
      });
    });
})();

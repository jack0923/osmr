(() => {
  document.documentElement.classList.add("js");

  const demo = document.querySelector("#demo");
  if (demo) {
    const MEASURES = { comfort: "820px", wide: "1120px", full: "100%" };
    const widthButtons = Array.from(demo.querySelectorAll("[data-demo-width]"));
    widthButtons.forEach((button) => {
      button.addEventListener("click", () => {
        const value = MEASURES[button.dataset.demoWidth] || MEASURES.comfort;
        demo.style.setProperty("--demo-measure", value);
        widthButtons.forEach((other) => {
          const on = other === button;
          other.classList.toggle("is-on", on);
          other.setAttribute("aria-pressed", String(on));
        });
      });
    });

    const langButtons = Array.from(demo.querySelectorAll("[data-demo-lang-btn]"));
    const setLang = (lang) => {
      demo.dataset.demoLang = lang;
      langButtons.forEach((button) => {
        const on = button.dataset.demoLangBtn === lang;
        button.classList.toggle("is-on", on);
        button.setAttribute("aria-pressed", String(on));
      });
    };
    langButtons.forEach((button) => {
      button.addEventListener("click", () => setLang(button.dataset.demoLangBtn));
    });
    setLang(demo.dataset.demoLang || "zh");
  }

  const figure = document.querySelector("#translation-figure");
  if (figure) {
    const fill = () => figure.classList.add("is-filled");
    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            fill();
            observer.disconnect();
          });
        },
        { threshold: 0.3 },
      );
      observer.observe(figure);
      // Safety: never leave the copied blocks invisible if the observer never fires.
      window.setTimeout(fill, 5000);
    } else {
      fill();
    }
  }
})();
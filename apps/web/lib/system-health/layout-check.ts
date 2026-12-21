export type ClippedControl = {
  tag: string;
  label: string;
  className: string;
  left: number;
  right: number;
};

export type LayoutInspection = {
  viewportWidth: number;
  contentWidth: number;
  clippedControls: ClippedControl[];
};

export function inspectCurrentLayout(): LayoutInspection {
  const viewportWidth = document.documentElement.clientWidth;
  const contentWidth = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
  const clippedControls = [...document.querySelectorAll<HTMLElement>("a,button,input,select,textarea")]
    .flatMap((element) => {
      const rect = element.getBoundingClientRect();
      const style = window.getComputedStyle(element);
      if (rect.width <= 0 || rect.height <= 0 || rect.bottom <= 0 || rect.top >= window.innerHeight) return [];
      if (style.visibility === "hidden" || style.display === "none" || element.closest('[aria-hidden="true"], [inert]')) return [];

      const sidebarShell = element.closest(".responsive-sidebar-shell");
      if (viewportWidth <= 960 && sidebarShell && !sidebarShell.classList.contains("is-mobile-open")) return [];

      let ancestor = element.parentElement;
      while (ancestor && ancestor !== document.body) {
        const ancestorStyle = window.getComputedStyle(ancestor);
        if (/(auto|scroll)/.test(ancestorStyle.overflowX) && ancestor.scrollWidth > ancestor.clientWidth + 1) return [];
        ancestor = ancestor.parentElement;
      }

      if (rect.left >= -1 && rect.right <= viewportWidth + 1) return [];
      return [{
        tag: element.tagName.toLowerCase(),
        label: (element.getAttribute("aria-label") || element.innerText || element.getAttribute("href") || "").trim().slice(0, 60),
        className: typeof element.className === "string" ? element.className.slice(0, 80) : "",
        left: Math.round(rect.left),
        right: Math.round(rect.right),
      }];
    });

  return { viewportWidth, contentWidth, clippedControls };
}

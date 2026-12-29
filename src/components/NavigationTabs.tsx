import React from "react";

export type TabType = "STOCKS" | "DIVIDENDS" | "BULLETINS" | "COMMUNITY";

/** Tabs in display order, for the arrow keys. */
const TAB_ORDER: readonly TabType[] = ["STOCKS", "DIVIDENDS", "BULLETINS", "COMMUNITY"];

interface NavigationTabsProps {
  activeTab: TabType;
  onTabChange: (tab: TabType) => void;
  /** Shows the community tab, hidden while the community is closed. */
  hasCommunity?: boolean;
}

export const NavigationTabs: React.FC<NavigationTabsProps> = ({
  activeTab,
  onTabChange,
  hasCommunity = false
}) => {
  const tabs = hasCommunity ? TAB_ORDER : TAB_ORDER.filter((tab) => tab !== "COMMUNITY");
  const tabRefs = React.useRef<Record<TabType, HTMLButtonElement | null>>({
    STOCKS: null,
    DIVIDENDS: null,
    BULLETINS: null,
    COMMUNITY: null,
  });

  // On a phone the tabs are wider than the screen: the active one is brought into view, without moving the page.
  React.useEffect(() => {
    const tab = tabRefs.current[activeTab];
    const list = tab?.parentElement;
    if (!tab || !list) return;
    const [tabBox, listBox] = [tab.getBoundingClientRect(), list.getBoundingClientRect()];
    if (tabBox.right > listBox.right) list.scrollLeft += tabBox.right - listBox.right;
    else if (tabBox.left < listBox.left) list.scrollLeft -= listBox.left - tabBox.left;
  }, [activeTab]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, currentTab: TabType) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;

    event.preventDefault();
    const step = event.key === "ArrowRight" ? 1 : -1;
    const nextTab = tabs[(tabs.indexOf(currentTab) + step + tabs.length) % tabs.length];
    onTabChange(nextTab);
    tabRefs.current[nextTab]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label="Sections de suivi BRVM"
      className="flex border-b-2 border-ink mb-6 font-mono font-bold text-xs uppercase tracking-wider overflow-x-auto whitespace-nowrap"
    >
      <button
        ref={(element) => { tabRefs.current.STOCKS = element; }}
        id="stocks-tab"
        type="button"
        role="tab"
        aria-selected={activeTab === "STOCKS"}
        aria-controls="stocks-panel"
        tabIndex={activeTab === "STOCKS" ? 0 : -1}
        onClick={() => onTabChange("STOCKS")}
        onKeyDown={(event) => handleKeyDown(event, "STOCKS")}
        className={`px-3 sm:px-5 py-3 border-t-2 border-l-2 border-r-2 border-ink transition-all duration-200 focus-visible:ring-2 focus-visible:ring-blue-500 ${
          activeTab === "STOCKS"
            ? "bg-white text-ink border-b-2 border-b-white translate-y-[2px]"
            : "bg-paper/40 text-ink/60 hover:text-ink hover:bg-paper/70"
        }`}
      >
        <span className="hidden sm:inline">📊 </span>Cotations
      </button>
      <button
        ref={(element) => { tabRefs.current.DIVIDENDS = element; }}
        id="dividends-tab"
        type="button"
        role="tab"
        aria-selected={activeTab === "DIVIDENDS"}
        aria-controls="dividends-panel"
        tabIndex={activeTab === "DIVIDENDS" ? 0 : -1}
        onClick={() => onTabChange("DIVIDENDS")}
        onKeyDown={(event) => handleKeyDown(event, "DIVIDENDS")}
        className={`px-3 sm:px-5 py-3 border-t-2 border-l-2 border-r-2 border-ink ml-2 transition-all duration-200 focus-visible:ring-2 focus-visible:ring-emerald-500 ${
          activeTab === "DIVIDENDS"
            ? "bg-white text-ink border-b-2 border-b-white translate-y-[2px]"
            : "bg-paper/40 text-ink/60 hover:text-ink hover:bg-paper/70"
        }`}
      >
        <span className="hidden sm:inline">📅 </span>Dividendes
      </button>
      <button
        ref={(element) => { tabRefs.current.BULLETINS = element; }}
        id="bulletins-tab"
        type="button"
        role="tab"
        aria-selected={activeTab === "BULLETINS"}
        aria-controls="bulletins-panel"
        tabIndex={activeTab === "BULLETINS" ? 0 : -1}
        onClick={() => onTabChange("BULLETINS")}
        onKeyDown={(event) => handleKeyDown(event, "BULLETINS")}
        className={`px-3 sm:px-5 py-3 border-t-2 border-l-2 border-r-2 border-ink ml-2 transition-all duration-200 focus-visible:ring-2 focus-visible:ring-rose-500 flex items-center space-x-2 relative ${
          activeTab === "BULLETINS"
            ? "bg-white text-ink border-b-2 border-b-white translate-y-[2px]"
            : "bg-paper/40 text-ink/60 hover:text-ink hover:bg-paper/70"
        }`}
      >
        <span className="hidden sm:inline">📰 Bulletins Officiels (BOC)</span>
        <span className="sm:hidden">BOC</span>
        <span className="bg-rose-500 text-white font-sans text-[9px] font-bold px-1.5 py-0.5" aria-hidden="true">
          IA
        </span>
      </button>
      {hasCommunity && (
        <button
          ref={(element) => { tabRefs.current.COMMUNITY = element; }}
          id="community-tab"
          type="button"
          role="tab"
          aria-selected={activeTab === "COMMUNITY"}
          aria-controls="community-panel"
          tabIndex={activeTab === "COMMUNITY" ? 0 : -1}
          onClick={() => onTabChange("COMMUNITY")}
          onKeyDown={(event) => handleKeyDown(event, "COMMUNITY")}
          className={`px-3 sm:px-5 py-3 border-t-2 border-l-2 border-r-2 border-ink ml-2 transition-all duration-200 focus-visible:ring-2 focus-visible:ring-blue-500 ${
            activeTab === "COMMUNITY"
              ? "bg-white text-ink border-b-2 border-b-white translate-y-[2px]"
              : "bg-paper/40 text-ink/60 hover:text-ink hover:bg-paper/70"
          }`}
        >
          <span className="hidden sm:inline">💬 </span>Communauté
        </button>
      )}
    </div>
  );
};

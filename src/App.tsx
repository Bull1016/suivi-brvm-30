import React, { useCallback, useEffect, useMemo, useState, lazy, Suspense } from "react";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/react";
import type { StockData } from "@/lib/brvm/types";

// Hooks (audit M-08): data fetching and filters live outside the component
import { useAccount } from "./hooks/useAccount";
import { useStatusMessage } from "./hooks/useStatusMessage";
import { useStocks } from "./hooks/useStocks";
import { useStockFilters } from "./hooks/useStockFilters";
import { useCompanyDescription } from "./hooks/useCompanyDescription";
import { useBulletins } from "./hooks/useBulletins";
import { downloadStocksCsv } from "./utils/csv";
import { useComparison } from "./hooks/useComparison";
import { useFavorites } from "./hooks/useFavorites";
import { useMarketFundamentals } from "./hooks/useMarketFundamentals";
import { useRatioFilters } from "./hooks/useRatioFilters";
import { COMMUNITY_PATH, METHODOLOGY_PATH, PRIVACY_PATH, withCommunitySubject } from "./utils/route";
import { ratioCoverage, ratioNote } from "./utils/ratioFilters";
import { ComparisonBar } from "./components/ComparisonBar";
import { ComparisonPanel } from "./components/ComparisonPanel";

// Components
import { StatusBanner } from "./components/StatusBanner";
import { CompositionUpdateBanner } from "./components/CompositionUpdateBanner";
import { Header } from "./components/Header";
import { AccountMenu } from "./components/account/AccountMenu";
import { NavigationTabs, TabType } from "./components/NavigationTabs";
import { CommunityFeed } from "./components/community/CommunityFeed";
import { HomeDiscussions } from "./components/community/PostPreview";
import { BentoMetrics } from "./components/BentoMetrics";
import { SectorVariations } from "./components/SectorVariations";
import { MarketMovers } from "./components/MarketMovers";
import { StockFilters } from "./components/StockFilters";
import { RatioFilters } from "./components/RatioFilters";
import { DividendCalendar } from "./components/DividendCalendar";
import { StocksTable } from "./components/StocksTable";
import { DividendLegend } from "./components/DividendLegend";
import { StockDetailDrawer } from "./components/StockDetailDrawer";
import { BulletinsSidebar } from "./components/Bulletins/BulletinsSidebar";

// Lazy load heavy Markdown analysis view to optimize initial JS bundle size (NEW-08)
const BulletinAnalysisView = lazy(() =>
  import("./components/Bulletins/BulletinAnalysisView").then((m) => ({
    default: m.BulletinAnalysisView,
  }))
);

export default function App({ initialTab = "STOCKS" }: { initialTab?: TabType }) {
  const lastYear = new Date().getFullYear() - 1;

  const [activeTab, setActiveTab] = useState<TabType>(initialTab);
  // The drawer follows the selected symbol, so it always shows the latest data of the stock.
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);

  const { statusMsg, showStatus } = useStatusMessage();
  const account = useAccount();

  // The community has its own address, so that it can be linked and a Google sign-in comes back to it.
  const changeTab = useCallback((tab: TabType) => {
    setActiveTab(tab);
    const { search } = window.location;
    window.history.replaceState(window.history.state, "", tab === "COMMUNITY" ? `${COMMUNITY_PATH}${search}` : `/${withCommunitySubject(search, "")}`);
  }, []);
  useEffect(() => {
    const followAddress = () => {
      const isCommunity = window.location.pathname.startsWith(COMMUNITY_PATH);
      setActiveTab((tab) => (isCommunity ? "COMMUNITY" : tab === "COMMUNITY" ? "STOCKS" : tab));
    };
    window.addEventListener("popstate", followAddress);
    return () => window.removeEventListener("popstate", followAddress);
  }, []);
  const {
    stocks,
    isLoadingStocks,
    lastSync,
    isSyncing,
    brvm30Url,
    compositionVersion,
    compositionUpdate,
    indices,
    sessionDate,
    error,
    dividendUpdates,
    triggerSync,
    syncStockDividends,
  } = useStocks(showStatus);
  const { favorites, toggleFavorite } = useFavorites();
  const ratioFilters = useRatioFilters();
  const [isRatioPanelUsed, setIsRatioPanelUsed] = useState(false);
  const market = useMarketFundamentals(isRatioPanelUsed || ratioFilters.activeCount > 0 || activeTab === "DIVIDENDS");
  const filters = useStockFilters(stocks, favorites, ratioFilters.bounds, market.bySymbol);
  const coverage = useMemo(() => (market.bySymbol ? ratioCoverage(stocks, market.bySymbol) : null), [stocks, market.bySymbol]);
  const ratioNotes = useMemo(
    () =>
      market.bySymbol && ratioFilters.activeCount > 0
        ? Object.fromEntries(stocks.map((s) => [s.symbol, ratioNote(s, market.bySymbol?.[s.symbol], ratioFilters.bounds)]))
        : undefined,
    [stocks, market.bySymbol, ratioFilters.bounds, ratioFilters.activeCount]
  );
  const {
    bulletins,
    isLoadingBulletins,
    selectedBulletin,
    setSelectedBulletin,
    analysis: bulletinAnalysis,
    sources: bulletinSources,
    isAnalyzing: isAnalyzingBulletin,
    analysisError,
    loadingStep: bulletinLoadingStep,
    fetchBulletins,
    runBulletinAnalysis,
  } = useBulletins(activeTab === "BULLETINS", showStatus);

  const selectedStock = useMemo(
    () => filters.processedStocks.find((s) => s.symbol === selectedSymbol) ?? null,
    [filters.processedStocks, selectedSymbol]
  );
  const {
    description: companyDescription,
    sources: companyDescriptionSources,
    origin: companyDescriptionOrigin,
    isFetching: isFetchingDescription,
  } = useCompanyDescription(selectedStock?.symbol ?? null, selectedStock?.country ?? null);

  // A dividend resynchronization stays attached to its stock: another drawer never shows it.
  const selectedDividendUpdate = selectedStock ? dividendUpdates[selectedStock.symbol] : undefined;

  const selectStock = useCallback((stock: StockData) => setSelectedSymbol(stock.symbol), []);
  const closeStockDrawer = useCallback(() => setSelectedSymbol(null), []);

  // Comparator (FEAT-11): selection in memory only, filled from the drawer.
  const comparison = useComparison(filters.processedStocks);
  const [isComparisonOpen, setIsComparisonOpen] = useState(false);
  const toggleCompare = useCallback(
    (symbol: string) => (comparison.isCompared(symbol) ? comparison.remove(symbol) : comparison.add(symbol)),
    [comparison]
  );
  const openComparison = useCallback(() => {
    setSelectedSymbol(null);
    setIsComparisonOpen(true);
  }, []);
  const closeComparison = useCallback(() => setIsComparisonOpen(false), []);

  // ─── Render ──────────────────────────────────────────────────────

  return (
    <div className={`min-h-screen bg-paper text-ink font-sans antialiased touch-manipulation ${comparison.compared.length > 0 ? "pb-40" : "pb-12"}`}>
      {/* Toast notification */}
      <StatusBanner statusMsg={statusMsg} />

      {/* Main container */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8">
        {/* Page header */}
        <Header
          brvm30Url={brvm30Url}
          isSyncing={isSyncing}
          lastSync={lastSync}
          sessionDate={sessionDate}
          onTriggerSync={triggerSync}
          account={<AccountMenu account={account} showStatus={showStatus} />}
        />

        {/* Pending composition detected from the official avis */}
        <CompositionUpdateBanner
          compositionUpdate={compositionUpdate}
          currentStocks={stocks}
        />

        {/* Tab navigation */}
        <NavigationTabs
          activeTab={activeTab}
          onTabChange={changeTab}
          hasCommunity={account.status?.isOpen === true || activeTab === "COMMUNITY"}
        />

        {/* ── STOCKS TAB ─────────────────────────────────────────── */}
        <div
          id="stocks-panel"
          role="tabpanel"
          aria-labelledby="stocks-tab"
          hidden={activeTab !== "STOCKS"}
        >
            {/* KPI bento cards */}
            <BentoMetrics stats={filters.stats} indices={indices} brvm30Url={brvm30Url} compositionVersion={compositionVersion} />

            {/* Session change of each sector */}
            <SectorVariations stocks={filters.processedStocks} sessionDate={sessionDate} />

            {/* Rises, falls and best yields of the session */}
            <MarketMovers stocks={filters.processedStocks} onSelectStock={selectStock} />

            {/* Most popular posts; read again each time the tab comes back */}
            {activeTab === "STOCKS" && account.status?.isOpen && <HomeDiscussions />}

            {/* Search + filters toolbar */}
            <StockFilters
              searchTerm={filters.searchTerm}
              setSearchTerm={filters.setSearchTerm}
              dividendFilter={filters.dividendFilter}
              setDividendFilter={filters.setDividendFilter}
              selectedSector={filters.selectedSector}
              setSelectedSector={filters.setSelectedSector}
              minPrice={filters.minPrice}
              setMinPrice={filters.setMinPrice}
              maxPrice={filters.maxPrice}
              setMaxPrice={filters.setMaxPrice}
              pricePreset={filters.pricePreset}
              setPricePreset={filters.setPricePreset}
              selectedCountry={filters.selectedCountry}
              setSelectedCountry={filters.setSelectedCountry}
              stocksFilteredByOthers={filters.stocksForSectorCounts}
              stocksForCountryCounts={filters.stocksForCountryCounts}
              applyPricePreset={filters.applyPricePreset}
              favoritesOnly={filters.favoritesOnly}
              setFavoritesOnly={filters.setFavoritesOnly}
              favoriteCount={favorites.length}
              performancePeriod={filters.performancePeriod}
              setPerformancePeriod={filters.setPerformancePeriod}
              onResetAll={ratioFilters.clear}
              exportCount={filters.filteredAndSortedStocks.length}
              onExportCsv={() => downloadStocksCsv(filters.filteredAndSortedStocks)}
            />

            <RatioFilters
              bounds={ratioFilters.bounds}
              onChange={ratioFilters.setBound}
              onClear={ratioFilters.clear}
              onOpen={() => setIsRatioPanelUsed(true)}
              coverage={coverage}
              total={stocks.length}
              isLoading={market.isLoading}
              error={market.error}
              onRetry={market.retry}
              excluded={filters.excludedForMissingRatio}
            />

            {/* Data table */}
            <StocksTable
              stocks={filters.filteredAndSortedStocks}
              selectedStock={selectedStock}
              onSelectStock={selectStock}
              favorites={favorites}
              performancePeriod={filters.performancePeriod}
              notes={ratioNotes}
              onToggleFavorite={toggleFavorite}
              emptyMessage={
                filters.favoritesOnly && favorites.length === 0
                  ? "Aucun titre suivi : ajoutez-en avec l'étoile du tableau."
                  : undefined
              }
              sortField={filters.sortField}
              sortDirection={filters.sortDirection}
              onSort={filters.handleSort}
              error={error}
              isLoading={isLoadingStocks}
            />

            {/* Dividend eligibility legend */}
            <DividendLegend lastYear={lastYear} />
        </div>

        {/* ── DIVIDENDS TAB ───────────────────────────────────────── */}
        <div id="dividends-panel" role="tabpanel" aria-labelledby="dividends-tab" hidden={activeTab !== "DIVIDENDS"}>
          {activeTab === "DIVIDENDS" && (
            <DividendCalendar
              stocks={filters.processedStocks}
              bySymbol={market.bySymbol}
              isLoading={market.isLoading}
              error={market.error}
              onRetry={market.retry}
            />
          )}
        </div>

        {/* ── BULLETINS TAB ───────────────────────────────────────── */}
        <div
          id="bulletins-panel"
          role="tabpanel"
          aria-labelledby="bulletins-tab"
          hidden={activeTab !== "BULLETINS"}
          className="grid grid-cols-1 lg:grid-cols-12 gap-8 mb-8"
        >
            <BulletinsSidebar
              bulletins={bulletins}
              selectedBulletin={selectedBulletin}
              isLoadingBulletins={isLoadingBulletins}
              onSelectBulletin={setSelectedBulletin}
              onRefreshBulletins={fetchBulletins}
            />
            {/* Mounted only when the tab is open so the lazy Markdown chunk is not fetched on page load. */}
            {activeTab === "BULLETINS" && (
            <Suspense fallback={
              <div className="lg:col-span-8 bg-white border-2 border-ink p-8 font-mono text-xs text-ink">
                Chargement du module d'analyse…
              </div>
            }>
              <BulletinAnalysisView
                selectedBulletin={selectedBulletin}
                bulletinAnalysis={bulletinAnalysis}
                bulletinSources={bulletinSources}
                isAnalyzingBulletin={isAnalyzingBulletin}
                analysisError={analysisError}
                bulletinLoadingStep={bulletinLoadingStep}
                onRunAnalysis={runBulletinAnalysis}
              />
            </Suspense>
            )}
        </div>

        {/* ── COMMUNITY TAB ───────────────────────────────────────── */}
        <div id="community-panel" role="tabpanel" aria-labelledby="community-tab" hidden={activeTab !== "COMMUNITY"}>
          {activeTab === "COMMUNITY" && <CommunityFeed account={account} stocks={stocks} showStatus={showStatus} />}
        </div>

        <footer className="font-mono text-xs flex flex-wrap gap-x-6">
          <a href={METHODOLOGY_PATH} className="inline-flex min-h-[44px] items-center underline hover:no-underline">
            Méthodologie : sources, calculs et limites
          </a>
          <a href={PRIVACY_PATH} className="inline-flex min-h-[44px] items-center underline hover:no-underline">
            Confidentialité
          </a>
        </footer>
      </main>

      {/* Slide-in detail drawer */}
      <StockDetailDrawer
        selectedStock={selectedStock}
        onClose={closeStockDrawer}
        companyDescription={companyDescription}
        companyDescriptionSources={companyDescriptionSources}
        companyDescriptionOrigin={companyDescriptionOrigin}
        isFetchingDescription={isFetchingDescription}
        isUpdatingDividends={selectedDividendUpdate?.updating ?? false}
        dividendUpdateMsg={selectedDividendUpdate?.message ?? null}
        onSyncDividends={syncStockDividends}
        lastYear={lastYear}
        isCompared={selectedStock ? comparison.isCompared(selectedStock.symbol) : false}
        isComparisonFull={comparison.isFull}
        onToggleCompare={toggleCompare}
        isFavorite={selectedStock ? favorites.includes(selectedStock.symbol) : false}
        onToggleFavorite={toggleFavorite}
      />

      {/* Comparator (FEAT-11) */}
      <ComparisonBar
        compared={comparison.compared}
        canCompare={comparison.canCompare}
        onRemove={comparison.remove}
        onClear={comparison.clear}
        onOpen={openComparison}
      />
      <ComparisonPanel
        isOpen={isComparisonOpen && comparison.canCompare}
        compared={comparison.compared}
        onClose={closeComparison}
      />
      
      {/* Vercel Web Analytics */}
      <Analytics />
      <SpeedInsights />
    </div>
  );
}

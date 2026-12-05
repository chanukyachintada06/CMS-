import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  DEFAULT_SITE_SECTIONS,
  supabase,
  type SiteSection,
  type SiteSectionKey,
} from '@/lib/supabase';

interface PortfolioContextValue {
  sections: SiteSection[];
  loadingSections: boolean;
  hasDbSections: boolean;
  revision: number;
  getSection: (key: SiteSectionKey) => SiteSection;
  isSectionVisible: (key: SiteSectionKey) => boolean;
  isDescriptionVisible: (key: SiteSectionKey) => boolean;
  refreshPortfolio: () => Promise<void>;
}

const PortfolioContext = createContext<PortfolioContextValue | null>(null);

export function PortfolioProvider({ children }: { children: React.ReactNode }) {
  const [dbSections, setDbSections] = useState<SiteSection[]>([]);
  const [hasDbSections, setHasDbSections] = useState(false);
  const [loadingSections, setLoadingSections] = useState(true);
  const [revision, setRevision] = useState(0);

  const loadSections = useCallback(async () => {
    const { data, error } = await supabase
      .from('site_sections')
      .select('*')
      .order('display_order', { ascending: true });

    if (!error && Array.isArray(data) && data.length > 0) {
      const byKey = new Map<string, SiteSection>();
      for (const row of data) {
        byKey.set(String(row.section_key), row as SiteSection);
      }

      const merged = DEFAULT_SITE_SECTIONS.map((def) => {
        const found = byKey.get(def.section_key);
        if (found) return found;
        return { ...def, is_visible: false };
      });

      merged.sort((a, b) => a.display_order - b.display_order);
      setDbSections(merged);
      setHasDbSections(true);
    } else if (!error && Array.isArray(data) && data.length === 0) {
      setDbSections(DEFAULT_SITE_SECTIONS);
      setHasDbSections(false);
    } else {
      setDbSections(DEFAULT_SITE_SECTIONS);
      setHasDbSections(false);
    }

    setLoadingSections(false);
  }, []);

  const refreshPortfolio = useCallback(async () => {
    await loadSections();
    setRevision((n) => n + 1);
  }, [loadSections]);

  useEffect(() => {
    loadSections();

    const channel = supabase
      .channel('portfolio-live-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'site_sections' },
        () => {
          loadSections();
          setRevision((n) => n + 1);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'projects' },
        () => setRevision((n) => n + 1)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'achievements' },
        () => setRevision((n) => n + 1)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'skills' },
        () => setRevision((n) => n + 1)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'experience' },
        () => setRevision((n) => n + 1)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'certifications' },
        () => setRevision((n) => n + 1)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'blog_posts' },
        () => setRevision((n) => n + 1)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'blog_giscus_config' },
        () => setRevision((n) => n + 1)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'chatbot_kb' },
        () => setRevision((n) => n + 1)
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadSections]);

  const sections = useMemo(
    () => (dbSections.length > 0 ? dbSections : DEFAULT_SITE_SECTIONS),
    [dbSections]
  );

  const sectionMap = useMemo(() => {
    const map = new Map<SiteSectionKey, SiteSection>();
    for (const s of sections) {
      map.set(s.section_key, s);
    }
    return map;
  }, [sections]);

  const getSection = useCallback(
    (key: SiteSectionKey): SiteSection => {
      return (
        sectionMap.get(key) ||
        DEFAULT_SITE_SECTIONS.find((s) => s.section_key === key)!
      );
    },
    [sectionMap]
  );

  const isSectionVisible = useCallback(
    (key: SiteSectionKey): boolean => {
      return getSection(key).is_visible;
    },
    [getSection]
  );

  const isDescriptionVisible = useCallback(
    (key: SiteSectionKey): boolean => {
      return getSection(key).description_visible;
    },
    [getSection]
  );

  return (
    <PortfolioContext.Provider
      value={{
        sections,
        loadingSections,
        hasDbSections,
        revision,
        getSection,
        isSectionVisible,
        isDescriptionVisible,
        refreshPortfolio,
      }}
    >
      {children}
    </PortfolioContext.Provider>
  );
}

export function usePortfolio() {
  const ctx = useContext(PortfolioContext);
  if (!ctx) {
    throw new Error('usePortfolio must be used inside PortfolioProvider');
  }
  return ctx;
}

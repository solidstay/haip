import { Dialog } from '@base-ui/react/dialog';
import { useDashboardFeatures } from '../../context/DashboardFeaturesContext';
import { useEffect, useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';
import { useProperty } from '../../context/PropertyContext';
import { useAuth } from '../../context/AuthContext';
import { useDashboardNavigation, withPropertyScope } from '../../lib/dashboard-navigation';
import { useSettingsNavigation } from '../../lib/settings-navigation';

interface SearchResult {
  type: string;
  id: string;
  propertyId?: string;
  propertyName?: string;
  title: string;
  subtitle?: string;
  href: string;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

export default function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const { showLink } = useDashboardFeatures();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { propertyId, isPortfolioMode, properties, propertiesLoading, propertiesError } = useProperty();
  const { hasPermission } = useAuth();
  const nav = useDashboardNavigation();
  const { general, perProperty } = useSettingsNavigation(open);
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const term = query.trim();
  const hasTerm = term.length >= 2;

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(term), 200);
    return () => clearTimeout(timer);
  }, [term]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setDebounced('');
    }
  }, [open]);

  const searchRecords = open && hasTerm && term === debounced && !!propertyId;
  const { data: records = [], isFetching, isError } = useQuery({
    queryKey: ['search', debounced, propertyId, isPortfolioMode],
    queryFn: async ({ signal }) => {
      const endpoint = isPortfolioMode ? '/v1/search/portfolio' : '/v1/search';
      const params = { q: debounced, propertyId: isPortfolioMode ? undefined : propertyId };
      const res = await api.get(endpoint, { params, signal, skipErrorToast: true });
      return (res.data?.data ?? res.data ?? []) as SearchResult[];
    },
    enabled: searchRecords,
    retry: false,
  });

  if (!open) return null;

  const normalizedTerm = term.toLocaleLowerCase();
  const words = normalizedTerm.split(/\s+/);
  const matches = (label: string) => hasTerm && words.every(word => label.toLocaleLowerCase().includes(word));
  const pages = nav.flatMap(section => section.items.map(item => ({
    title: t(item.labelKey),
    to: withPropertyScope(item.to, propertyId),
  })));
  pages.push({ title: t('nav.settings'), to: withPropertyScope('/settings', propertyId) });
  const settings = [...general, ...perProperty]
    .filter(item => matches(item.title) || matches(`${t('nav.settings')} ${item.title}`));
  const pageResults: SearchResult[] = [...pages.filter(item => matches(item.title)), ...settings]
    .map(item => ({ type: t('search.page'), id: item.to, href: item.to, title: item.title }));
  const canEditProperty = hasPermission('settings.manage');
  const propertyResults: SearchResult[] = properties
    .filter(property => matches(`${property.name} ${property.code}`))
    .map(property => ({
      type: t('search.property'),
      id: property.id,
      title: property.name,
      subtitle: property.code,
      href: withPropertyScope(canEditProperty
        ? `/properties/${encodeURIComponent(property.id)}`
        : `/properties?q=${encodeURIComponent(property.name)}`, propertyId),
    }));

  const localResults = [...new Map([...propertyResults, ...pageResults].map(result => [result.href, result])).values()];
  const isExactMatch = (result: SearchResult) => [result.title, result.subtitle]
    .some(label => label?.toLocaleLowerCase() === normalizedTerm);
  localResults.sort((a, b) => Number(isExactMatch(b)) - Number(isExactMatch(a)));
  const results = localResults.concat(searchRecords ? records.filter(result => showLink(result.href)) : []);
  const waiting = hasTerm && (propertiesLoading || (!!propertyId && (term !== debounced || isFetching)));
  const failed = hasTerm && (propertiesError || (searchRecords && isError));

  function selectResult(result: SearchResult) {
    navigate(result.href);
    onClose();
  }

  return (
    <Dialog.Root open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-[100] bg-black/40" />
        <Dialog.Popup initialFocus={inputRef} className="fixed left-1/2 top-[15dvh] z-[100] flex max-h-[75dvh] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-2xl">
          <Dialog.Title className="sr-only">{t('search.title')}</Dialog.Title>
          <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-100">
            <Search size={18} className="text-telivity-mid-grey flex-shrink-0" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label={t('search.title')}
              placeholder={t('search.placeholder')}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing && results[0]) {
                  event.preventDefault();
                  selectResult(results[0]);
                }
              }}
              className="min-w-0 flex-1 text-base outline-none text-telivity-navy placeholder:text-telivity-mid-grey"
            />
            <Dialog.Close className="rounded p-2 hover:bg-telivity-light-grey" aria-label={t('search.close')}>
              <X size={16} className="text-telivity-mid-grey" aria-hidden="true" />
            </Dialog.Close>
          </div>
          <div className="min-h-0 max-h-80 overflow-y-auto">
            {!hasTerm ? (
              <p className="px-4 py-6 text-sm text-telivity-mid-grey text-center">
                {t('search.minimumCharacters')}
                <span className="block text-xs mt-1">⌘K / Ctrl+K</span>
              </p>
            ) : results.length > 0 ? (
              <ul>
                {results.map((r) => (
                  <li key={`${r.type}-${r.id}-${r.propertyId}`}>
                    <button
                      className="w-full text-left px-4 py-2.5 hover:bg-telivity-light-grey transition-colors border-b border-gray-50 last:border-0"
                      onClick={() => selectResult(r)}
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] uppercase font-semibold text-telivity-teal bg-telivity-teal/10 px-1.5 py-0.5 rounded">
                          {r.type}
                        </span>
                        <span className="text-sm font-medium text-telivity-navy truncate">{r.title}</span>
                      </div>
                      {(r.subtitle || r.propertyName) && (
                        <p className="text-xs text-telivity-mid-grey mt-0.5 truncate">
                          {[r.propertyName, r.subtitle].filter(Boolean).join(' · ')}
                        </p>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {hasTerm && (
              <p role="status" className={waiting || failed || !results.length
                ? 'px-4 py-4 text-center text-sm text-telivity-mid-grey'
                : 'sr-only'}>
                {waiting ? t('search.searching') : failed ? t('search.loadFailed')
                  : results.length ? t('search.resultCount', { count: results.length }) : t('search.noResults')}
              </p>
            )}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Global keyboard shortcut hook — opens command palette on ⌘K / Ctrl+K */
export function useCommandPaletteShortcut(onToggle: () => void) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey) && !e.repeat) {
        e.preventDefault();
        onToggle();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onToggle]);
}

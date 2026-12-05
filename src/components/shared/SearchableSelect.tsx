import { Children, Fragment, isValidElement, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode, type SelectHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Search } from 'lucide-react';

interface OptionItem { value: string; label: string; disabled?: boolean; group?: string }

type OptionElement = ReactElement<{ value?: string | number; disabled?: boolean; children?: ReactNode }>;

function flatten(nodes: ReactNode, group?: string, out: OptionItem[] = []): OptionItem[] {
  Children.forEach(nodes, node => {
    if (!isValidElement(node)) return;
    const el = node as OptionElement;
    if (el.type === 'option') {
      const value = el.props.value ?? el.props.children;
      out.push({ value: String(value ?? ''), label: String(el.props.children ?? value ?? ''), disabled: el.props.disabled, group });
    } else if (el.type === 'optgroup') {
      flatten(el.props.children, String((el.props as { label?: string }).label ?? ''), out);
    } else if (el.type === Fragment) {
      flatten(el.props.children, group, out);
    } else {
      flatten((el.props as { children?: ReactNode }).children, group, out);
    }
  });
  return out;
}

/** Drop-in replacement for <select className="select"> — same value/onChange API,
 *  opens a searchable list: typing filters options, arrows + Enter pick, Esc closes. */
export function SearchableSelect({ value, onChange, children, className = '', disabled, required, defaultValue, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  const options = useMemo(() => flatten(children), [children]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);
  const [internal, setInternal] = useState<string | undefined>(undefined);
  const [rect, setRect] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Controlled when `value` is passed; otherwise tracks its own selection so
  // uncontrolled forms reading form.elements[name].value still work.
  const effective = value !== undefined ? String(value) : (internal ?? String(defaultValue ?? ''));
  const current = options.find(o => o.value === effective) ?? options.find(o => o.value === '');
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter(o => o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q)) : options;
  }, [options, query]);
  const selectable = filtered.filter(o => !o.disabled);

  const measure = () => {
    const el = buttonRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - r.bottom - 8;
    const spaceAbove = r.top - 8;
    const openUp = spaceBelow < 260 && spaceAbove > spaceBelow;
    const room = openUp ? spaceAbove : spaceBelow;
    const width = Math.max(r.width, 224);
    setRect({
      top: openUp ? Math.max(8, r.top - Math.min(room, 260) - 4) : r.bottom + 4,
      left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)),
      width,
      maxHeight: Math.max(120, Math.min(room, 220)),
    });
  };

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (rootRef.current?.contains(t) || listRef.current?.parentElement?.contains(t)) return;
      setOpen(false);
    };
    const onShift = () => measure();
    document.addEventListener('mousedown', onDoc);
    window.addEventListener('scroll', onShift, true);
    window.addEventListener('resize', onShift);
    return () => { document.removeEventListener('mousedown', onDoc); window.removeEventListener('scroll', onShift, true); window.removeEventListener('resize', onShift); };
  }, [open]);

  useEffect(() => {
    listRef.current?.children[highlight]?.scrollIntoView({ block: 'nearest' });
  }, [highlight]);

  const choose = (item: OptionItem) => {
    setOpen(false);
    setInternal(item.value);
    if (item.value === effective) return;
    onChange?.({ target: { value: item.value }, currentTarget: { value: item.value } } as React.ChangeEvent<HTMLSelectElement>);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') { e.preventDefault(); setQuery(''); setHighlight(0); setOpen(true); }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setHighlight(h => Math.min(selectable.length - 1, h + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHighlight(h => Math.max(0, h - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); const item = selectable[highlight]; if (item) choose(item); }
  };

  const hiddenSelect = <select {...rest} tabIndex={-1} aria-hidden value={effective} onChange={() => undefined} required={required} disabled={disabled} className="sr-only absolute w-px h-px opacity-0 pointer-events-none">{children}</select>;

  return (
    <div ref={rootRef} className="relative">
      {hiddenSelect}
      <button ref={buttonRef} type="button" disabled={disabled} onClick={() => { setQuery(''); setHighlight(0); setOpen(o => { if (!o) measure(); return !o; }); }} onKeyDown={onKeyDown}
        className={`${className} flex items-center justify-between gap-2 text-left disabled:opacity-60`} aria-haspopup="listbox" aria-expanded={open}>
        <span className={`truncate ${current?.value === '' ? 'text-slate-400' : ''}`}>{current?.label ?? '—'}</span>
        <ChevronDown size={14} className="shrink-0 text-slate-400" />
      </button>
      {open && rect && createPortal(
        <div style={{ position: 'fixed', top: rect.top, left: rect.left, width: rect.width, maxHeight: rect.maxHeight }} className="z-[90] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
            <Search size={13} className="shrink-0 text-slate-400" />
            <input autoFocus value={query} onChange={e => { setQuery(e.target.value); setHighlight(0); }} onKeyDown={onKeyDown}
              placeholder="Type to filter…" className="w-full bg-transparent text-sm outline-none placeholder:text-slate-300" />
          </div>
          <div ref={listRef} role="listbox" style={{ maxHeight: rect.maxHeight - 44 }} className="overflow-y-auto py-1">
            {filtered.map((o, i) => {
              const selIndex = selectable.indexOf(o);
              return o.disabled && !o.group ? null : (
                <Fragment key={`${o.group ?? ''}:${o.value}:${i}`}>
                  {o.group && (i === 0 || filtered[i - 1].group !== o.group) && <p className="px-3 pt-2 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">{o.group}</p>}
                  <button type="button" role="option" aria-selected={o.value === effective} disabled={o.disabled}
                    onMouseDown={e => e.preventDefault()} onClick={() => choose(o)} onMouseEnter={() => setHighlight(selIndex)}
                    className={`flex w-full items-center gap-2 px-3 py-2 text-left text-sm ${selIndex === highlight ? 'bg-brand-50 text-brand-800' : 'text-slate-700'} ${o.disabled ? 'opacity-40' : ''} ${o.value === effective ? 'font-semibold' : ''}`}>
                    <span className="truncate">{o.label}</span>
                  </button>
                </Fragment>
              );
            })}
            {filtered.length === 0 && <p className="px-3 py-4 text-center text-xs text-slate-400">No matches</p>}
          </div>
        </div>, document.body)}
    </div>
  );
}

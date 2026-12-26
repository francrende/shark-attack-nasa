import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import { Loader2, MapPin, Search, Settings2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
  isCoordinateOutsideArgentina,
  parseCoordinateQuery,
  searchMapLocations,
  type MapSearchResult,
} from '../services/geocodeClient'

interface MapSearchBarProps {
  selectedProvinces: string[]
  onOpenMapSettings: () => void
  onSelectLocation: (result: MapSearchResult) => void
}

export function MapSearchBar({
  selectedProvinces,
  onOpenMapSettings,
  onSelectLocation,
}: MapSearchBarProps) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<MapSearchResult[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [isDropdownOpen, setIsDropdownOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)

  const containerRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const lastFetchedQueryRef = useRef('')
  const lastSelectedResultRef = useRef<MapSearchResult | null>(null)

  const cancelInFlight = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort()
      abortRef.current = null
    }
  }, [])

  useEffect(() => {
    return () => cancelInFlight()
  }, [cancelInFlight])

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [])

  const runSearch = useCallback(
    async (rawText: string, autoPickFirst: boolean) => {
      const trimmed = rawText.trim()
      if (!trimmed) return

      cancelInFlight()

      if (isCoordinateOutsideArgentina(trimmed)) {
        lastFetchedQueryRef.current = trimmed
        setResults([])
        setHasSearched(true)
        setIsSearching(false)
        setSearchError('Las coordenadas están fuera de Argentina.')
        setIsDropdownOpen(true)
        setActiveIndex(-1)
        return
      }

      const controller = new AbortController()
      abortRef.current = controller

      setIsSearching(true)
      setSearchError(null)
      setIsDropdownOpen(true)

      try {
        const found = await searchMapLocations(
          trimmed,
          selectedProvinces,
          controller.signal
        )
        if (controller.signal.aborted) return

        lastFetchedQueryRef.current = trimmed
        setResults(found)
        setHasSearched(true)
        setActiveIndex(found.length > 0 ? 0 : -1)

        if (autoPickFirst && found.length > 0) {
          lastSelectedResultRef.current = found[0]
          lastFetchedQueryRef.current = found[0].label
          onSelectLocation(found[0])
          setQuery(found[0].label)
          setIsDropdownOpen(false)
        }
      } catch (err) {
        if (controller.signal.aborted) return
        setResults([])
        setHasSearched(true)
        setSearchError(
          err instanceof Error
            ? err.message
            : 'No fue posible buscar la ubicación. Intente nuevamente.'
        )
      } finally {
        if (!controller.signal.aborted) {
          setIsSearching(false)
        }
      }
    },
    [cancelInFlight, onSelectLocation, selectedProvinces]
  )

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < 3 || trimmed === lastFetchedQueryRef.current) {
      return
    }

    const coordMatch = parseCoordinateQuery(trimmed, selectedProvinces)
    if (coordMatch) {
      const timer = window.setTimeout(() => {
        setResults([coordMatch])
        setHasSearched(true)
        setSearchError(null)
        setIsDropdownOpen(true)
        setActiveIndex(0)
        lastFetchedQueryRef.current = trimmed
      }, 120)
      return () => window.clearTimeout(timer)
    }

    if (isCoordinateOutsideArgentina(trimmed)) {
      const timer = window.setTimeout(() => {
        setResults([])
        setHasSearched(true)
        setSearchError('Las coordenadas están fuera de Argentina.')
        setIsDropdownOpen(true)
        setActiveIndex(-1)
        lastFetchedQueryRef.current = trimmed
      }, 120)
      return () => window.clearTimeout(timer)
    }

    const timer = window.setTimeout(() => {
      void runSearch(trimmed, false)
    }, 320)

    return () => window.clearTimeout(timer)
  }, [query, runSearch, selectedProvinces])

  const handleChooseResult = (result: MapSearchResult) => {
    lastSelectedResultRef.current = result
    lastFetchedQueryRef.current = result.label
    setQuery(result.label)
    setIsDropdownOpen(false)
    setSearchError(null)
    onSelectLocation(result)
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmed = query.trim()
    if (!trimmed) {
      inputRef.current?.focus()
      return
    }

    if (
      lastSelectedResultRef.current &&
      lastSelectedResultRef.current.label === trimmed
    ) {
      handleChooseResult(lastSelectedResultRef.current)
      return
    }

    if (
      trimmed === lastFetchedQueryRef.current &&
      results.length > 0
    ) {
      const target = results[activeIndex >= 0 ? activeIndex : 0]
      if (target) {
        handleChooseResult(target)
        return
      }
    }

    void runSearch(trimmed, true)
  }

  const handleClear = () => {
    cancelInFlight()
    lastSelectedResultRef.current = null
    lastFetchedQueryRef.current = ''
    setQuery('')
    setResults([])
    setHasSearched(false)
    setSearchError(null)
    setIsSearching(false)
    setIsDropdownOpen(false)
    setActiveIndex(-1)
    inputRef.current?.focus()
  }

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      setIsDropdownOpen(false)
      return
    }
    if (!isDropdownOpen || results.length === 0) return

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((prev) => (prev + 1) % results.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1))
    }
  }

  const showDropdown =
    isDropdownOpen &&
    (isSearching || searchError !== null || results.length > 0 || hasSearched)

  return (
    <div ref={containerRef} className="relative w-full sm:w-72">
      <form
        className="flex h-10 items-center rounded-md bg-popover pr-1 pl-1 shadow-md focus-within:ring-[3px] focus-within:ring-ring/50 pointer-coarse:h-12"
        role="search"
        aria-label="Buscar ubicaciones en el mapa"
        onSubmit={handleSubmit}
      >
        <Button type="submit" variant="ghost" size="icon-sm" aria-label="Buscar ubicación" title="Buscar ubicación">
          {isSearching ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Search aria-hidden="true" />}
        </Button>
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          className="min-w-0 flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-muted-foreground"
          value={query}
          onChange={(event) => {
            const nextVal = event.target.value
            setQuery(nextVal)
            setSearchError(null)
            if (nextVal.trim().length < 3) {
              cancelInFlight()
              lastFetchedQueryRef.current = ''
              setResults([])
              setHasSearched(false)
              setIsSearching(false)
              setIsDropdownOpen(false)
              setActiveIndex(-1)
            }
          }}
          onFocus={() => {
            if (results.length > 0 || searchError) {
              setIsDropdownOpen(true)
            }
          }}
          onKeyDown={handleInputKeyDown}
          placeholder="Localidad o coordenadas"
          aria-label="Buscar localidad o coordenadas en Argentina"
          aria-expanded={showDropdown}
          aria-controls="resultados-ubicacion"
          aria-activedescendant={showDropdown && results[activeIndex] ? `ubicacion-${activeIndex}` : undefined}
          aria-autocomplete="list"
        />
        {query.length > 0 && (
          <Button type="button" variant="ghost" size="icon-sm" onClick={handleClear} aria-label="Limpiar búsqueda" title="Limpiar búsqueda">
            <X aria-hidden="true" />
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onOpenMapSettings}
          aria-label="Administrar campos y provincias"
          title="Administrar campos y provincias"
        >
          <Settings2 aria-hidden="true" />
        </Button>
      </form>

      {showDropdown && (
        <div
          id="resultados-ubicacion"
          className="absolute inset-x-0 top-full z-10 mt-1 max-h-72 overflow-y-auto rounded-md bg-popover p-1 text-sm shadow-md"
          role="listbox"
          aria-label="Resultados de ubicación"
        >
          {isSearching && <p className="px-3 py-2 text-muted-foreground">Buscando ubicaciones…</p>}
          {!isSearching && searchError && (
            <p className="px-3 py-2 text-destructive" role="alert">
              {searchError}
            </p>
          )}
          {!isSearching && !searchError && hasSearched && results.length === 0 && (
            <p className="px-3 py-2 text-muted-foreground">No se encontraron ubicaciones en Argentina.</p>
          )}
          {!isSearching &&
            !searchError &&
            results.map((item, idx) => (
              <button
                key={item.id}
                id={`ubicacion-${idx}`}
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                className={cn(
                  'flex w-full cursor-pointer items-start gap-2 rounded-sm px-3 py-2 text-left hover:bg-accent',
                  idx === activeIndex && 'bg-accent'
                )}
                onClick={() => handleChooseResult(item)}
              >
                <MapPin size={14} className="mt-0.5 shrink-0 text-earth-brown" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block truncate font-medium">{item.label}</span>
                  <span className="block truncate text-xs text-muted-foreground">{item.secondaryLabel}</span>
                </span>
              </button>
            ))}
        </div>
      )}
    </div>
  )
}

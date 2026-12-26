import { AnimatePresence, motion } from 'motion/react'
import type { ReactNode } from 'react'

/** Contenido que se abre y se cierra con altura animada. El botón que lo controla lleva `aria-expanded`. */
export function Desplegable({ abierto, children }: { abierto: boolean; children: ReactNode }) {
  return (
    <AnimatePresence initial={false}>
      {abierto && (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          className="overflow-hidden"
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  )
}

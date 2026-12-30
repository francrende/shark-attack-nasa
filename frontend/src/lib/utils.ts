import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

/** Une clases y resuelve las de Tailwind que se pisan: gana la última. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

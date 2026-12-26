import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Aviso } from './Aviso'

interface Props {
  children: ReactNode
}

/** Si una vista falla al dibujarse, muestra un aviso en su lugar: sin esto React deja la página vacía. */
export class LimiteDeError extends Component<Props, { fallo: boolean }> {
  state = { fallo: false }

  static getDerivedStateFromError() {
    return { fallo: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack)
  }

  render() {
    if (!this.state.fallo) return this.props.children
    return (
      <div className="flex min-h-60 flex-1 items-center justify-center bg-background p-6">
        <Aviso tono="error" className="max-w-lg" onReintentar={() => this.setState({ fallo: false })}>
          <p className="font-medium">No fue posible mostrar esta pantalla.</p>
          <p>Intente de nuevo. Sus datos guardados no se modificaron.</p>
        </Aviso>
      </div>
    )
  }
}

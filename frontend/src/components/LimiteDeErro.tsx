import { Component, type ErrorInfo, type ReactNode } from 'react';

/**
 * Isola uma parte da árvore para que um erro dentro dela não derrube o app.
 *
 * **Por que este arquivo existe, com nome e data.** Em 02/09/2026 a abertura 3D passou
 * `args={[null, null, count]}` para um `<instancedMesh>`. O construtor do `Mesh` do three
 * declara `constructor(geometry = new BufferGeometry(), ...)`, e parâmetro default do
 * JavaScript **não** dispara com `null` — só com `undefined`. Resultado: `geometry` ficou
 * `null`, `updateMorphTargets()` leu `null.morphAttributes`, e o React desmontou a árvore
 * inteira. O `#root` ficou vazio e o produto virou uma tela preta.
 *
 * O bug do `null` foi corrigido. Este componente existe porque a **classe** do problema não
 * tem correção pontual: um enfeite conseguiu apagar um terminal de operação. Num produto em
 * que alguém tem dinheiro na tela, nenhuma animação, cena ou painel decorativo pode ter esse
 * poder. Envolva com isto e o pior caso passa a ser "o enfeite sumiu".
 *
 * **Não use isto para engolir erro de lógica de negócio.** Um sinal que não calcula precisa
 * falhar alto, não desaparecer em silêncio. Isto é para o que é dispensável por definição.
 */

interface Props {
  children: ReactNode;
  /** O que mostrar no lugar. O padrão é nada — some, e a tela por baixo continua inteira. */
  reserva?: ReactNode;
  /** Nome do trecho isolado, para o log dizer o que caiu. */
  nome?: string;
}

interface Estado {
  caiu: boolean;
}

export class LimiteDeErro extends Component<Props, Estado> {
  override state: Estado = { caiu: false };

  static getDerivedStateFromError(): Estado {
    return { caiu: true };
  }

  override componentDidCatch(erro: Error, info: ErrorInfo): void {
    // `console.error` e não silêncio: o usuário não pode ser interrompido por um enfeite
    // que quebrou, mas quem for depurar precisa achar o rastro. Sumir sem deixar log
    // trocaria uma tela preta por um mistério.
    console.error(`[${this.props.nome ?? 'trecho isolado'}] caiu e foi removido da tela`, erro, info.componentStack);
  }

  override render(): ReactNode {
    if (this.state.caiu) return this.props.reserva ?? null;
    return this.props.children;
  }
}

import { NavLink, Outlet, useNavigate } from 'react-router-dom';

import { useAuth } from '../lib/auth';
import { reais } from '../lib/formato';
import { useSinaisAoVivo } from '../lib/useSinaisAoVivo';

/**
 * Navegação por **trabalho**, não por tela.
 *
 * A versão anterior tinha oito itens num nível só — Mesa · Alertas · Sala WIN · Sala WDO ·
 * Gráfico · Diário · Histórico · Conhecimento — e três defeitos que se somavam:
 *
 * 1. **Mesa, Alertas e Sala respondiam a mesma pergunta** ("o que está acontecendo agora")
 *    em três enquadramentos diferentes. O operador tinha que escolher qual dos três abrir
 *    sem nada na tela explicando a diferença.
 * 2. **`Sala WIN` e `Sala WDO` gastavam dois dos oito slots num parâmetro.** O ativo é um
 *    seletor, não um destino.
 * 3. **O Gráfico vivia separado da Sala**, o que tornava impossível ver o preço ao lado do
 *    raciocínio — justamente o que este produto existe para fazer.
 *
 * Agora são dois destinos e um grupo de conta. `Operar` é o produto; `Estudar` é o que
 * sustenta a confiança nele. Um item de menu só se ganha quando o operador vai até ele com
 * uma pergunta diferente na cabeça.
 */
interface ItemNav {
  para: string;
  rotulo: string;
  descricao: string;
  /** `end` do NavLink: só a rota exata marca como ativa. Necessário na raiz. */
  fim?: boolean;
}

const GRUPOS: { titulo: string; itens: ItemNav[] }[] = [
  {
    titulo: 'Operar',
    itens: [
      {
        para: '/',
        rotulo: 'Operação',
        fim: true,
        descricao: 'gráfico ao vivo e os alertas de entrada',
      },
      {
        para: '/mercado',
        rotulo: 'Mercado',
        descricao: 'WIN e WDO agora, a forma do dia e o fechamento do pregão',
      },
    ],
  },
  {
    titulo: 'Estudar',
    itens: [
      {
        para: '/motor',
        rotulo: 'Motor',
        descricao: 'o que ele detecta, o que foi medido, e o backtest',
      },
    ],
  },
];

export function Layout() {
  const { usuario, sair } = useAuth();
  const { estado } = useSinaisAoVivo();
  const navegar = useNavigate();

  async function aoSair() {
    await sair();
    navegar('/entrar');
  }

  return (
    <div className="min-h-screen">
      {/*
        No mobile o cabeçalho quebra em duas linhas — e isso não é preferência, é correção
        de defeito medido: a 390px a linha única transbordava 123px, produzindo rolagem
        horizontal em TODAS as rotas. Marca e conta ficam na primeira linha; a navegação
        desce para a segunda, com rolagem própria caso cresça. A partir de `lg` volta a ser
        uma barra só.

        Os alvos de toque têm `min-h-11` (44px) abaixo de `lg`: os links tinham 32px de
        altura, abaixo do piso de 44x44 que a fase 04 do pipeline define para toque.
      */}
      <header className="sticky top-0 z-20 border-b border-borda bg-fundo/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2 lg:h-14 lg:flex-nowrap lg:gap-8 lg:py-0">
          <NavLink to="/" className="flex min-h-11 items-center gap-2 lg:min-h-0">
            <span className="text-lg" aria-hidden="true">
              📈
            </span>
            <span className="font-semibold tracking-tight">
              Cronos <span className="text-marca">Trader</span>
            </span>
          </NavLink>

          <div className="ml-auto flex items-center gap-3 lg:order-3 lg:gap-4">
            <IndicadorConexao estado={estado} />
            <div className="hidden text-right sm:block">
              <p className="text-xs text-texto-suave">{usuario?.nome}</p>
              <p className="numerico text-xs text-texto-fraco">{reais(usuario?.capital ?? 0)}</p>
            </div>
            <button
              onClick={aoSair}
              className="flex min-h-11 items-center rounded-lg border border-borda px-3 text-sm text-texto-suave transition-colors hover:border-borda-forte hover:text-texto lg:min-h-0 lg:py-1.5"
            >
              Sair
            </button>
          </div>

          <nav className="order-last -mx-1 flex w-full items-center gap-4 overflow-x-auto px-1 lg:order-2 lg:mx-0 lg:w-auto lg:gap-6 lg:overflow-visible lg:px-0">
            {GRUPOS.map((grupo) => (
              <div key={grupo.titulo} className="flex shrink-0 items-center gap-1">
                <span className="rotulo mr-1 hidden lg:inline">{grupo.titulo}</span>
                {grupo.itens.map((item) => (
                  <NavLink
                    key={item.para}
                    to={item.para}
                    end={item.fim}
                    title={item.descricao}
                    className={({ isActive }) =>
                      `flex min-h-11 items-center whitespace-nowrap rounded-lg px-3 text-sm transition-colors lg:min-h-0 lg:py-1.5 ${
                        isActive
                          ? 'bg-superficie-alta text-texto'
                          : 'text-texto-suave hover:bg-superficie hover:text-texto'
                      }`
                    }
                  >
                    {item.rotulo}
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-[1600px] px-4 py-6">
        <Outlet />
      </main>

      <footer className="mx-auto max-w-[1600px] px-4 pb-8">
        <p className="text-xs leading-relaxed text-texto-fraco">
          Ferramenta de <strong>apoio à decisão</strong> — não é recomendação de investimento.
          Mini-índice e mini-dólar são contratos alavancados: a perda pode superar o capital
          depositado. Nenhuma taxa de acerto histórica garante resultado futuro.
        </p>
      </footer>
    </div>
  );
}

function IndicadorConexao({ estado }: { estado: 'conectando' | 'conectado' | 'desconectado' }) {
  const config = {
    conectado: { cor: 'bg-alta', texto: 'ao vivo' },
    conectando: { cor: 'bg-aviso animate-pulse', texto: 'conectando' },
    desconectado: { cor: 'bg-baixa', texto: 'offline' },
  }[estado];

  return (
    <span className="flex items-center gap-1.5 text-xs text-texto-fraco" title="Conexão de sinais ao vivo">
      <span className={`h-1.5 w-1.5 rounded-full ${config.cor}`} />
      {config.texto}
    </span>
  );
}

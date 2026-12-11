import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';

import { aberturaJaVista } from './cena/sessao';
import { Layout } from './components/Layout';
import { LimiteDeErro } from './components/LimiteDeErro';
import { Carregando } from './components/ui';
import { useAuth } from './lib/auth';
import { Conhecimento } from './paginas/Conhecimento';
import { Entrar } from './paginas/Entrar';
import { Mercado } from './paginas/Mercado';
import { Operacao } from './paginas/Operacao';
import { Registrar } from './paginas/Registrar';

/**
 * A cena 3D é carregada sob demanda: o three.js pesa ~870 kB e no chunk principal atrasaria
 * a interatividade de **todo** carregamento, inclusive dos que nunca vão montar a abertura
 * porque ela já rodou nesta aba.
 */
const Cinematica = lazy(() =>
  import('./cena/Cinematica').then((modulo) => ({ default: modulo.Cinematica })),
);

/**
 * Teto de vida da abertura.
 *
 * Se em 8 segundos ela não terminou sozinha, alguma coisa não vai terminar nunca — chunk
 * preso na rede, `transitionend` que não dispara, aba congelada no meio. O app não pode
 * ficar refém disso, e o custo de errar para o lado de encerrar cedo é o usuário perder um
 * filme; o de errar para o outro lado é ele perder o produto.
 */
const TETO_DA_ABERTURA_MS = 8000;

export function App() {
  const { usuario, carregando } = useAuth();

  /**
   * `useState` com inicializador preguiçoso: `aberturaJaVista()` toca `sessionStorage` e
   * não pode rodar a cada render.
   */
  const [aberturaConcluida, setAberturaConcluida] = useState(aberturaJaVista);
  const concluirAbertura = useCallback(() => setAberturaConcluida(true), []);

  // O relógio de guarda roda em paralelo à própria linha do tempo da cena. Ele nunca deve
  // vencer numa execução saudável — existe só para o caso em que ela trava.
  useEffect(() => {
    if (aberturaConcluida) return;
    const guarda = window.setTimeout(concluirAbertura, TETO_DA_ABERTURA_MS);
    return () => window.clearTimeout(guarda);
  }, [aberturaConcluida, concluirAbertura]);

  /**
   * **A abertura é estritamente aditiva.** Ela entra por cima de uma tela que já está
   * montada e nunca decide o que é renderizado por baixo.
   *
   * A versão anterior fazia o contrário: durante a checagem de sessão, a cinemática era a
   * *única* coisa na árvore. Quando ela quebrou, não sobrou nada — tela preta, produto
   * inacessível. Duas travas agora impedem que isso volte:
   *
   * - `LimiteDeErro` — se a cena lançar, ela some e o app continua;
   * - `fallback={null}` — enquanto o chunk viaja, o que aparece é a tela de baixo, não uma
   *   capa opaca que vira tela preta se o chunk nunca chegar.
   */
  const abertura = !aberturaConcluida && (
    <LimiteDeErro nome="abertura 3D" reserva={null}>
      <Suspense fallback={null}>
        <Cinematica
          aoConcluir={concluirAbertura}
          legenda={carregando ? 'verificando sessão…' : undefined}
        />
      </Suspense>
    </LimiteDeErro>
  );

  return (
    <>
      {conteudo({ carregando, autenticado: Boolean(usuario) })}
      {abertura}
    </>
  );
}

/**
 * O que fica por baixo da abertura. Sempre existe — mesmo durante a checagem de sessão,
 * que é justamente quando a árvore ficava vazia antes.
 */
function conteudo({ carregando, autenticado }: { carregando: boolean; autenticado: boolean }) {
  if (carregando) return <Carregando texto="verificando sessão…" />;

  if (!autenticado) {
    return (
      <Routes>
        <Route path="/entrar" element={<Entrar />} />
        <Route path="/registrar" element={<Registrar />} />
        <Route path="*" element={<Navigate to="/entrar" replace />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        {/*
          Três destinos, e cada um responde uma pergunta diferente:

            /         o que eu faço AGORA        — gráfico ao vivo e alertas medidos
            /mercado  onde os dois contratos estão — e como o pregão fechou
            /motor    o que o motor detecta, e de onde tirou

          `Desempenho` saiu: agregava um placar que ninguém abria, e a informação que ele
          realmente carregava — a taxa de acerto medida de cada padrão — passou para dentro
          do alerta, que é onde ela muda uma decisão. Medição num destino separado é
          auditoria; medição colada no alerta é produto.

          `Sala` virou `Operação` e perdeu cinco dos nove painéis. Nenhum deles era inútil,
          e é assim que uma tela morre: ninguém acrescenta o painel inútil, acrescenta-se o
          nono painel útil.
        */}
        <Route path="/" element={<Operacao />} />
        <Route path="/mercado" element={<Mercado />} />
        <Route path="/motor" element={<Conhecimento />} />

        {/*
          Rotas antigas redirecionam em vez de dar 404 — links salvos e a barra do navegador
          continuam funcionando. `/sala/:ativo` vira query, que é o que o ativo sempre foi:
          um parâmetro da mesma tela.
        */}
        <Route path="/sala/:ativo" element={<RedirecionaSala />} />
        <Route path="/sala" element={<Navigate to="/" replace />} />
        <Route path="/mesa" element={<Navigate to="/" replace />} />
        <Route path="/alertas" element={<Navigate to="/" replace />} />
        <Route path="/grafico" element={<Navigate to="/" replace />} />
        {/* Os destinos de histórico agora apontam para o mercado: é lá que o placar do
            pregão passou a viver, junto do fechamento. */}
        <Route path="/desempenho" element={<Navigate to="/mercado" replace />} />
        <Route path="/diario" element={<Navigate to="/mercado" replace />} />
        <Route path="/historico" element={<Navigate to="/mercado" replace />} />
        <Route path="/sinais" element={<Navigate to="/mercado" replace />} />
        <Route path="/conhecimento" element={<Navigate to="/motor" replace />} />
        <Route path="/padroes" element={<Navigate to="/motor" replace />} />
        <Route path="/estudos" element={<Navigate to="/motor" replace />} />
        <Route path="/backtest" element={<Navigate to="/motor" replace />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

/** `/sala/wdo` → `/?ativo=WDO`. Preserva o ativo do link antigo em vez de descartá-lo. */
function RedirecionaSala() {
  const ativo = window.location.pathname.split('/').pop()?.toUpperCase();
  const destino = ativo === 'WIN' || ativo === 'WDO' ? `/?ativo=${ativo}` : '/';
  return <Navigate to={destino} replace />;
}

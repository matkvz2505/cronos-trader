import { useState } from 'react';

import { Diario } from './_Diario.pendente';
import { Sinais } from './_Sinais.pendente';

type Aba = 'periodo' | 'sinais';

/**
 * Desempenho — tudo que já aconteceu, num destino só.
 *
 * Antes eram dois itens de menu, `Diário` e `Histórico`, e a diferença entre eles não
 * estava em lugar nenhum da tela: os dois respondem "o que já aconteceu", um agregando
 * por período e o outro listando sinal a sinal. O operador tinha que abrir os dois para
 * descobrir qual queria.
 *
 * Juntos, a relação fica óbvia e vira navegação: o placar do período responde *quanto*, e
 * a lista responde *quais* — e a segunda é o detalhamento da primeira, não uma tela
 * paralela.
 */
export function Desempenho() {
  const [aba, setAba] = useState<Aba>('periodo');

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Desempenho</h1>
        <p className="mt-0.5 text-sm text-texto-suave">
          O que o motor emitiu e o que aconteceu depois — sempre com o custo já descontado.
        </p>
      </header>

      <div className="flex gap-0.5 rounded-lg border border-borda bg-fundo/60 p-0.5 w-fit">
        {(
          [
            ['periodo', 'Por período', 'placar do dia, da semana e do mês'],
            ['sinais', 'Sinal a sinal', 'a lista completa, com filtro'],
          ] as const
        ).map(([id, titulo, sub]) => (
          <button
            key={id}
            onClick={() => setAba(id)}
            title={sub}
            className={`rounded-md px-4 py-1.5 text-sm transition-colors ${
              aba === id
                ? 'bg-superficie-topo text-texto'
                : 'text-texto-suave hover:text-texto'
            }`}
          >
            {titulo}
          </button>
        ))}
      </div>

      {aba === 'periodo' ? <Diario /> : <Sinais />}
    </div>
  );
}

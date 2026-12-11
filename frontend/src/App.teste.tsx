import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A garantia estrutural: **a abertura não pode derrubar o produto.**
 *
 * Em 02/09/2026 ela derrubou. A cena 3D lançou no construtor, o React desmontou a árvore
 * inteira e o `#root` ficou vazio — tela preta, produto inacessível, sem mensagem nenhuma.
 * A causa pontual (um `null` onde o three esperava `undefined`) está corrigida e coberta em
 * `cena/instancia.teste.ts`.
 *
 * Estes testes cobrem a **classe** do problema, que é o que realmente importa: qualquer
 * erro dentro do enfeite tem que sobrar em "o enfeite sumiu", nunca em "o app sumiu".
 */

const estadoAuth = { usuario: null as unknown, carregando: false };

vi.mock('./lib/auth', () => ({
  useAuth: () => estadoAuth,
  ProvedorAuth: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock('./cena/sessao', () => ({
  aberturaJaVista: () => false,
  marcarAberturaVista: () => {},
}));

// A cinemática lança na montagem — exatamente o que a cena 3D fez em produção.
vi.mock('./cena/Cinematica', () => ({
  Cinematica: () => {
    throw new Error('WebGL explodiu, como em 02/09');
  },
}));

// As páginas fazem chamadas de rede na montagem; o alvo aqui é a árvore, não elas.
vi.mock('./lib/api', () => ({
  api: {
    get: () => new Promise(() => {}),
    post: () => new Promise(() => {}),
    comFiltros: (base: string) => base,
  },
  ErroApi: class extends Error {},
}));

const { App } = await import('./App');

function montar(rota = '/entrar') {
  return render(
    <MemoryRouter initialEntries={[rota]}>
      <App />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  estadoAuth.usuario = null;
  estadoAuth.carregando = false;
  // O `LimiteDeErro` loga o que capturou, de propósito. No teste isso é ruído esperado.
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('App com a abertura quebrada', () => {
  it('renderiza o login mesmo com a cena 3D lançando', async () => {
    montar('/entrar');

    // Se a árvore tivesse caído, não haveria nada — que é exatamente o defeito de produção.
    await waitFor(() => {
      expect(screen.getByLabelText(/e-mail/i)).toBeInTheDocument();
    });
  });

  it('mostra a tela de sessão durante a checagem, e não um vazio', async () => {
    estadoAuth.carregando = true;
    montar('/');

    await waitFor(() => {
      expect(screen.getByText(/verificando sessão/i)).toBeInTheDocument();
    });
  });

  it('não deixa o container do app vazio', async () => {
    const { container } = montar('/entrar');

    await waitFor(() => {
      expect(container.textContent?.trim()).not.toBe('');
    });
  });
});

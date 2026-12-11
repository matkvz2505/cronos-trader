# Estudos — o que foi medido, e o que a medição derrubou

Este arquivo registra as medições que sustentam os pesos do motor. Existe porque a
alternativa é o motor pontuar por convenção, e convenção em análise técnica é
majoritariamente folclore repetido até virar verdade.

Toda medição aqui é reproduzível:

```powershell
cd ai
python scripts/estudo_fibonacci.py dados/WDO_M5_real.csv --ativo WDO --tf M5
python scripts/estudo_estrutura.py dados/WIN_M5_real.csv --ativo WIN --tf M5
python scripts/funil.py dados/WIN_M5_real.csv --ativo WIN --tf M5
python scripts/experimento.py --ativos WDO WIN      # isola uma regra por vez
```

---

## 0. Onde o motor está — leia antes de qualquer outra coisa

> ⚠️ **Toda expectância em R publicada neste arquivo antes de 10/08 era BRUTA, sem custo.**
> `Operacao.resultado_em_r` divide pontos brutos pelo risco; `resultado_reais` desconta
> corretagem, emolumento e deslize. Eram duas bases contábeis lado a lado na mesma tabela,
> e a coluna pela qual o projeto decidia era a que não pagava custo. Ver §8.

Walk-forward de 4 janelas sobre 60.000 candles de cada ativo, **produção de verdade**
(`PADRAO`, com `vetar_expectancia_negativa=True`):

| | bruto | **LÍQUIDO** | n | dinheiro |
|---|---|---|---|---|
| WDO | +0,077R | **−0,080R** | 238 | −R$ 2.488 |
| WIN | +0,001R | **−0,037R** | 294 | −R$ 722 |

**Os dois são negativos depois do atrito.** O "+0,088R" que este arquivo exibia como o
estado do motor é bruto — e vinha de uma configuração que não é a que roda em produção
(a matriz de `experimento.py` parte de um baseline histórico com o veto de expectância
desligado). Corrigidos os dois problemas, o número honesto é o da tabela acima.

Isso não apaga o progresso de §0.2 — desligar o peso de janela melhorou o líquido tanto
quanto o bruto. O que muda é o **patamar**: o motor não está "quase lá", está medindo
vantagem bruta menor que o próprio atrito.

Um número que circulou antes e estava errado: **+0,04R em WIN**. Foi medido sobre a base
deslocada 3 horas — e o deslocamento entrava no score justamente pelo peso de janela. Não
era vantagem, era artefato. O que existe agora foi medido depois da correção.

---

## 0.1 Como uma regra entra no motor

A regra de decisão, escrita depois de errar: **uma mudança só é adotada se o efeito
aparecer nos DOIS ativos.** WIN e WDO são mercados diferentes; o que é real tende a
aparecer nos dois, o que é ruído aparece num só e some no outro.

E um corolário que custou caro: **não se adota a configuração que deu o melhor número no
teste.** Escolher pelo conjunto de teste transforma o teste em treino — é a mesma
memorização que o walk-forward existe para impedir, uma camada acima e muito mais difícil
de enxergar depois. `scripts/experimento.py` produz a tabela; a leitura é humana.

### O caso de 10/08/2026: três correções "óbvias", duas reprovadas

O motor aprovou duas vendas de WDO numa alta — uma foi estopada, a outra expirou. A
auditoria achou três defeitos reais e eu corrigi os três de uma vez. O conjunto piorou o
WDO de −0,027R para −0,092R, e "o conjunto piorou" não diz qual das três custou. Daí a
matriz:

| experimento | WDO | n | WIN | n |
|---|---|---|---|---|
| **base** | **+0,001R** | 254 | −0,060R | 297 |
| só veto do vizinho | −0,035R (−0,036) | 231 | −0,075R (−0,015) | 264 |
| só veto de expectância | −0,003R (−0,004) | 247 | −0,048R (+0,012) | 290 |
| só confiabilidade neutra | −0,075R (−0,076) | **382** | −0,066R (−0,006) | 391 |
| as três juntas | −0,073R | 325 | −0,078R | 327 |
| base + R:R 2,0 | −0,030R (−0,031) | 250 | −0,074R (−0,014) | 298 |
| base + R:R 2,5 | +0,034R (+0,033) | 181 | −0,017R (+0,043) | 202 |
| base + score 0,55 | −0,066R (−0,067) | 172 | −0,023R (+0,037) | 212 |

**Veto do vizinho — reprovado.** A ideia: viés neutro *por discordância* não deveria
liberar entrada contra o timeframe vizinho. O caso que a motivou era real. Piora os dois
ativos. A leitura provável é que o 15min contrariar o gatilho é a assinatura de um
**pullback**, que é onde entrada de reversão nasce — o veto matava o setup junto com o
erro. Ficou no código, desligado (`vetar_contra_vizinho`).

**Confiabilidade neutra — revertida.** A ideia: padrão sem medição no ativo não deveria
usar o prior do ebook como peso. Custou −0,076R no WDO, e o mecanismo está no `n`:
**254 → 382**. Não filtrou, **re-ranqueou** — vários padrões disparam no mesmo candle e
`confluencia.melhor()` escolhe um; achatando todas as confiabilidades, o desempate muda e
passa a escolher pior.

O episódio separou duas coisas que eu tinha juntado: usar o prior como **peso** é escolha
de modelagem e a medição a aprova; chamar o prior de **"confiabilidade medida em WDO" na
tela** era mentira, e isso se conserta na apresentação. Hoje a tese escreve *"acerto medido
em WDO: 42% em 38 operações"* ou *"confiabilidade estimada pelo ebook — ainda SEM medição
em WDO"*, conforme `foi_medida()`.

**R:R 2,5 — não adotado, apesar de melhorar os dois.** Mas a sequência 1,5 → 2,0 → 2,5 dá
+0,001 → −0,030 → +0,034: **não é monotônica**. Se subir o R:R ajudasse de verdade, o 2,0
estaria entre os dois. Não está — a assinatura é de ruído, e adotar o melhor número da
tabela é exatamente o erro que a regra acima proíbe.

---

## 0.2 O peso da janela do pregão — a única mudança aprovada

| experimento | WDO | n | WIN | n |
|---|---|---|---|---|
| base | +0,001R | 254 | −0,060R | 297 |
| **sem peso de horário** | **+0,088R** | 247 | **+0,019R** | 300 |
| sem peso + R:R 2,0 | +0,075R | 244 | −0,041R | 278 |

**Peso errado é pior que peso nenhum.** Os pesos (0,85 abertura · 1,15 manhã · 0,60 almoço
· 1,15 tarde) foram calibrados sobre a base deslocada 3 horas, então cada um ficou preso à
janela errada — o 1,15 da "manhã" premiava operações que aconteciam no meio da tarde. Um
peso assim não deixa apenas de ajudar: empurra o score na direção errada de forma
sistemática, em todo candle.

Três coisas dão crédito a este resultado, e é o contraste com o R:R 2,5 que as torna
visíveis:

1. **Hipótese pré-registrada.** A contaminação era conhecida antes de medir, desde a
   correção do fuso em 07/08. Não saiu de uma varredura.
2. **O `n` quase não muda** (254→247, 297→300). Melhora acompanhada de queda grande de
   amostra costuma ser sobrevivência dos sortudos; aqui as mesmas operações renderam mais.
3. **Mecanismo explicável que prevê o sinal do efeito** — e o efeito veio no sinal previsto,
   nos dois ativos.

Os pesos ficam desligados. Religá-los com os números antigos seria reintroduzir o bug de
fuso pela porta dos fundos. As faixas e os rótulos continuam valendo: `opera_agora()` ainda
barra pré-abertura e ajuste, e isso é horário em que não se abre posição, não nota de
confluência.

A remedição prometida aqui foi feita em 10/08 e está em §0.3. **Ela não devolveu os
pesos** — e o motivo é mais informativo que o veredito.

---

## 0.3 A remedição do peso de janela — feita, e reprovada por falta de amostra

A pergunta que §0.2 deixou aberta: o peso de janela é uma ideia ruim, ou só estava com os
números errados? Para responder sem trocar um palpite por outro, o peso passou a ser
**derivado da expectância medida na janela de TREINO** de cada passo do walk-forward e
aplicado na de teste — a mesma mecânica que já calibra a confiabilidade dos padrões
(`backtest.calibrar_janelas`, `peso = 1 + k × expectância_R`, travado em 0,70–1,30).

Derivar da base inteira e medir na base inteira seria ajustar e testar no mesmo dado. Por
isso a calibração entra **dentro** do laço.

| experimento | WDO | n | WIN | n |
|---|---|---|---|---|
| sem peso de horário *(produção)* | **+0,088R** | 247 | **+0,019R** | 300 |
| peso de janela medido no treino | +0,088R | 247 | −0,007R | 316 |
| peso medido, amplitude menor (k=0,5 · 0,85–1,15) | +0,088R | 247 | −0,001R | 308 |
| peso medido, amostra ≥ 60 | +0,088R | 247 | +0,019R | 300 |

**O WDO é idêntico nas quatro linhas — bit a bit.** Efeito exatamente zero não é "efeito
pequeno": é calibração vazia. E o dump dos pesos derivados confirma:

```
peso de janela MEDIDO no treino · WDO
    (nenhuma janela calibrada)

peso de janela MEDIDO no treino · WIN
    manha     nan   1.22   nan
```

Em 60.000 candles por ativo e três janelas de treino, o exercício inteiro produziu **um
único peso**: `manha = 1,22` no WIN, numa única das três janelas. E esse peso sozinho levou
o WIN de +0,019R para −0,007R.

A aritmética explica e prevê: ~82 operações por janela de walk-forward divididas em cinco
faixas de horário dão ~16 por faixa, abaixo do corte de 30. **Não há amostra para calibrar
horário nesta frequência de trades.**

A linha `amostra ≥ 60` é o controle que fecha o argumento: com o corte mais alto nenhuma
janela calibra em ativo nenhum, e os dois ativos voltam **exatamente** aos números de "sem
peso" (+0,088R / +0,019R, n idêntico). Toda a diferença das outras linhas vinha daquele
1,22 solitário.

E o `nan → 1,22 → nan` é, ele próprio, a assinatura de ruído: a mesma faixa do dia é
mensurável num período de treino e não nos dois vizinhos. Um peso que aparece e some entre
janelas adjacentes não é propriedade do relógio do mercado.

**Veredito: reprovado, e a flag `usar_peso_janela_medido` fica desligada.** O mecanismo fica
no código, como `vetar_contra_vizinho` — a hipótese continua razoável e o teste é barato de
repetir. O que mudou é que ela deixou de ser uma pendência de prazo indefinido e virou uma
**condição mensurável**: volta a valer a pena quando houver ≥30 operações por faixa de
horário por janela de treino, isto é, umas 5× a contagem atual de trades. Até lá, medir de
novo dá o mesmo resultado.

---

## 1. Fibonacci — quais níveis WIN e WDO realmente respeitam

**Amostra:** 60.000 candles de M5 por ativo (jun/2024 a ago/2026, XP), ~2.400 correções
com virada clara em cada.

### O método, e por que o método comum engana

A pergunta parece simples: "das vezes que o preço chegou em 61,8%, quantas ele parou ali?".
Medida assim, a resposta é **sempre** que os níveis profundos funcionam melhor:

```
nível    parou antes do próximo    densidade
0.236              2.9%              0.45
0.300              6.4%              0.78
0.382             15.5%              1.31
0.500             21.6%              1.83
0.618             45.9%              2.73
0.786             84.8%              3.96
```

Isso parece uma descoberta e não é. A correção **precisa** terminar em algum lugar antes
de 100%, então a probabilidade condicional de terminar na próxima faixa cresce com a
profundidade quer Fibonacci signifique algo ou não. A rampa monotônica é o resultado
esperado do acaso.

**O teste correto é local.** Em bins uniformes de 2% de retração, calcula-se a taxa de
virada (hazard) e pergunta-se se o bin do nível se destaca dos **vizinhos imediatos**. Um
nível que o mercado enxerga produz **pico local**; um número sem significado produz curva
lisa.

### Resultado

| Nível | WDO | WIN |
|---|---|---|
| 0,236 | 1,05× | 0,32× *(vale)* |
| 0,300 | 0,79× *(vale)* | 0,74× *(vale)* |
| 0,382 | 0,89× | 0,85× |
| **0,500** | **1,34× — PICO** | 0,99× |
| 0,618 | 1,14× | 1,19× |
| 0,786 | 1,01× | 0,72× *(vale)* |

Corte de destaque: 1,25× a vizinhança.

### Conclusões

**O WDO respeita 50%.** Único nível com pico estatístico real, em 2.376 correções. É o
que o motor usa — e só ele.

**O WIN não respeita Fibonacci nenhum em 5 minutos.** Nem 61,8% (1,19×, abaixo do corte),
nem 38,2%. O motor **não dá bônus de Fibonacci ao WIN**.

**38,2% e 61,8% — os dois níveis mais citados na literatura — não se destacam em nenhum
dos dois ativos.** A crença é real; o efeito, nestes ativos e neste timeframe, não.

**A faixa dos 30% é o oposto de suporte.** 0,79× no WDO e 0,74× no WIN: é onde o preço
*menos* costuma parar. Operar contra essa medição é escolher o pior lugar do gráfico.

### Como entra no código

`fibonacci.NIVEIS_RESPEITADOS` guarda `{ativo: {nível: razão}}`, e
`fibonacci.relevancia()` escala o bônus. Nível não medido devolve zero — deixar de
pontuar onde não há evidência não é o motor ficando pior, é ele parando de inventar
confluência.

> Limite honesto: isto mede M5 em ~2 anos de um contrato contínuo. Não diz que Fibonacci
> não funciona em nenhum timeframe nem em nenhum mercado — diz que não funciona **aqui**,
> com estes dados. Rodar o estudo em M15 e M60 é trabalho pendente.

---

## 2. Onde os sinais morriam — o funil

O primeiro backtest sobre dados reais produziu **90 sinais em 777 dias**: um a cada 8
dias, o que não é day trade. O funil localizou a causa:

```
candles avaliados                     59.970
com ao menos uma detecção             19.477   (32,5%)
aprovados na confluência               2.714   (13,9%)
sobreviveram ao viés multi-timeframe   1.938   (71,4%)
viraram SINAL                            106   (5,5%)   ← aqui

MORTAS NA DECISÃO
  R:R abaixo de 1.5                    1.824   ← 94% das mortes
```

**Causa:** `decisao._alvo` adotava a zona de suporte/resistência assim que ela estivesse
do lado certo da entrada, sem checar se pagava o risco. Uma zona logo acima do rompimento
virava alvo minúsculo, o R:R nascia morto — e o motor **nunca tentava a opção seguinte**.

**Correção:** percorrer as zonas da mais próxima à mais distante e ficar na primeira que
rende ao menos `rr_minimo`; se nenhuma serve, projeção de Fibonacci; por último, 2R fixo.
É a regra que um operador usa: se o alvo mais próximo não paga, olhe o próximo.

**Efeito:** 106 → 948 sinais (1,2 por pregão). Travado por
`test_zona_que_nao_paga_o_risco_e_descartada_pela_seguinte`.

---

## 3. Janelas do pregão — INVALIDADO em 07/08/2026, remedido e reprovado em 10/08

> ✅ **A remedição foi feita.** Ver §0.3: o peso passou a ser derivado do treino de cada
> janela do walk-forward e a medição o reprovou — não por a ideia ser ruim, mas porque em
> 60.000 candles o exercício inteiro produziu **um único peso calibrável**. Os números
> abaixo continuam inválidos; o que os substitui não é uma tabela nova, é a constatação de
> que não há amostra para construí-la nesta frequência de trades.

> ⚠️ **Os números desta seção estão presos ao horário errado. Não use para decidir nada.**
>
> Em 07/08/2026 descobriu-se que toda a base histórica estava **3 horas no passado**: o
> adapter do MT5 convertia o campo `time` com `datetime.fromtimestamp()`, aplicando o fuso
> da máquina sobre um valor que já era relógio do servidor. Detalhe em
> `ai/trader_ai/fontes/mt5.py:hora_do_servidor`.
>
> As operações medidas são reais e os agrupamentos, internamente consistentes. O que está
> errado é **a que hora do dia cada grupo corresponde** — some 3 horas em cada faixa abaixo
> para saber quando aquelas operações de fato aconteceram.
>
> A base foi reconstruída a partir dos CSVs corrigidos. **Falta rodar o estudo de novo.**

Medido em WIN, 60.000 candles — com os rótulos como estavam na época:

| Janela como rotulada | n | Expectância | Resultado | Hora real dos trades |
|---|---|---|---|---|
| **abertura-eua** (14h–16h) | 115 | **+0,40R** | +R$ 5.905 | **17h–18h25**, o fechamento |
| abertura (9h–10h) | 41 | +0,22R | +R$ 918 | 12h–13h |
| almoço (12h–14h) | 55 | +0,01R | −R$ 500 | 15h–17h |
| **tendência-manhã** (10h–12h) | 205 | **−0,28R** | **−R$ 11.948** | **13h–15h** |

O achado que sobrevive à correção é o **sinal**, não o rótulo: existe uma faixa do dia que
destrói capital com amostra grande (n=205) e outra que rende. O que caiu foi a explicação.
"A abertura americana traz direção" era narrativa sobre uma janela que nem era a abertura
americana — a bolsa dos EUA abre **10h30 de Brasília**, não 14h. E a faixa que eu chamava
de "tendência limpa da manhã" era, de fato, o meio da tarde.

É o custo exato de nomear uma janela pela causa que se imagina em vez da hora que ela é.
Os rótulos no código agora são `manha` / `tarde` / `fechamento`, sem causa embutida.

**Os pesos nunca foram recalibrados** — e agora há uma segunda razão para não recalibrar
às pressas. Ajustá-los na mesma série em que foram descobertos é a memorização contra a
qual o walk-forward existe; fazê-lo sobre rótulos que acabaram de mudar de significado
seria pior. Recalibrar exige treinar numa janela e medir na seguinte.

> Foi exatamente isso que §0.3 fez — e a resposta foi que a amostra por faixa de horário
> não chega perto do necessário. O achado que "sobrevive à correção" e está escrito acima
> (*"existe uma faixa do dia que destrói capital com n=205"*) precisa ser lido com cuidado:
> aquele n=205 é o total das quatro janelas somadas da série inteira, não o que existe
> dentro de uma janela de treino. É a diferença entre observar um padrão e conseguir
> calibrá-lo fora da amostra.

---

## 4. Médias móveis — quatro papéis

| Média | Papel |
|---|---|
| EMA 9 | condução e stop móvel; rápida demais para filtrar |
| SMA 21 | viés direcional do dia; funciona como S/R |
| SMA 200 | a mais observada do mundo; perdê-la ou superá-la é gatilho |
| RMA 400 (Wilder) | regime de fundo |

Sobre a de Wilder: a suavização de Wilder com período N tem a inércia de uma EMA de
`2N-1` — a RMA(400) responde como uma EMA(799). Inútil para timing, e é exatamente isso
que a torna boa para regime: "de que lado do mercado estamos" não deveria mudar a cada
cinco minutos.

O que pontua **não é o valor das médias, é o alinhamento entre elas**. Quatro médias
empilhadas na ordem descrevem um mercado com estrutura; embaraçadas descrevem um sem
direção, onde padrão de reversão é ruído. Entrar contra estrutura definida penaliza mais
(0,35) do que entrar a favor bonifica (0,30) — errar contra a estrutura custa mais caro
do que acertar a favor rende.

Há também penalidade de **esticamento**: preço a mais de 2 ATR da SMA21 começa a ser
penalizado. Comprar 3 ATR acima da média de viés é comprar o fim do impulso — acerta a
direção e perde dinheiro.

---

## 5. Estrutura gráfica — medida, e reprovada para o score

O motor detecta canal, rompimento, zona de oferta/demanda, RSI e Bollinger. A pergunta era
se algo disso deveria **mexer no score**. Peso inventado é pior que peso nenhum: vira sinal
ruim com aparência de bom.

**Método:** rodar o motor sobre a série inteira, anotar o contexto estrutural de cada
operação acionada, e comparar a expectância **com** e **sem** cada condição. Um fator só
entra se tiver amostra ≥ 30 dos dois lados, diferença ≥ 0,15R, **e sinal consistente entre
WIN e WDO**.

| Condição | WIN M5 | WDO M5 | Veredito |
|---|---|---|---|
| na zona certa (compra na demanda / venda na oferta) | +0,05R (n=71) | **−0,32R** (n=59) | **sinais opostos** |
| canal existe | −0,49R (n=4) | +0,01R (n=14) | sem amostra |
| a favor da borda do canal | −1,00R (n=3) | +0,17R (n=9) | sem amostra |
| fora da banda de Bollinger | −0,49R (n=5) | +0,29R (n=4) | sem amostra |
| rompimento recente a favor | n=0 | n=0 | nunca ocorreu |
| RSI extremo contra | n=0 | n=0 | nunca ocorreu |

**Nenhuma condição entra na confluência.** Três razões distintas:

**As de canal não têm amostra em 5 minutos** — consequência direta de canal ser figura de
timeframe maior (3,6% das janelas em M5 contra 31,4% em H1). Com 3 a 14 ocorrências em dois
anos, não há o que medir.

**"Na zona certa" tem sinal oposto nos dois ativos.** É a única com amostra decente, e
justamente por isso o critério de consistência importa: +0,05R no WIN e −0,32R no WDO não
é um fator, é ruído que encontrou um ativo. Ligá-la olhando só o WIN seria overfitting com
cara de descoberta.

**"RSI extremo contra" nunca ocorre, e isso é lógico.** Sinais de compra nascem de padrões
de reversão em tendência de baixa, onde o RSI está baixo — não em 70+. A condição estava
correta e é vazia por construção.

A estrutura continua fazendo o trabalho dela: **desenhar o gráfico e sustentar a tese**.
Não pontua.

---

## 6. Multi-timeframe — o gatilho se auto-vetava em 60min

Encontrado ao rodar o estudo acima em H1: **1 operação em 5.314 candles**. O funil mostrou
onde:

```
aprovados na confluência                 89
sobreviveram ao viés multi-timeframe     25   (28%)  ← 64 mortos aqui
viraram SINAL                             3
```

**Causa:** `montar_conjunto` incluía a própria série de gatilho no conjunto de viés. Com
H1 como gatilho, o viés passava a ser o próprio H1 — e um padrão de **reversão** tem, por
definição, direção oposta à tendência em que nasce. Todo sinal de reversão se auto-vetava.

Em 5 minutos o defeito era invisível: ali o viés vem de 15/30/60, timeframes diferentes do
gatilho. Só apareceu ao operar o motor no topo da escala.

**Correção:** o conjunto de viés passa a conter **apenas timeframes estritamente maiores**
que o do gatilho. Conjunto vazio significa *sem viés*, e a avaliação passa intacta —
ausência de informação não é informação contrária.

| | antes | depois |
|---|---|---|
| sobrevivência no MTF (H1) | 28% | **100%** |
| sinais (WIN H1, 2 anos) | 3 | **35** |
| WIN M5 | 208 acionadas | 208 acionadas *(inalterado)* |

M5 não muda porque o viés nunca consultava M5 — a correção é cirúrgica. Travado por
`test_conjunto_de_vies_nao_inclui_o_proprio_gatilho` e
`test_sem_vies_a_avaliacao_passa_intacta`.

---

## 7. Estado atual do edge

Medido em WIN M5, walk-forward de 5 janelas, depois de todas as correções acima:

```
expectância média fora da amostra:  +0,04R por operação
sinais:                             293 em 777 dias
```

Positiva, mas perto de zero — **não há edge comprovado**. O que existe são dois indícios
com amostra:

- **Engolfo de Alta**: n=143, 47,6% de acerto, +0,18R
- **janela da abertura americana**: n=115, 58,3%, +0,40R

Ambos precisam de validação fora da amostra antes de virarem regra. O produto mostra tudo
isso marcado como "amostra insuficiente" onde couber, e a convicção de cada sinal é
rebaixada quando a confiabilidade medida do padrão é baixa — mesmo que o score de
confluência seja alto.


---

## 8. O custo — o estudo que faltava, e que reenquadra todos os outros

```powershell
python scripts/estudo_custo.py --ativos WDO WIN
```

### 8.1 Duas bases contábeis na mesma tabela

`Operacao.resultado_em_r` = `resultado_pontos ÷ risco_pontos` — **bruto**.
`Operacao.resultado_reais` = ganho − corretagem − emolumento − deslize — **líquido**.

"Expectância positiva em R, negativa em dinheiro" nunca foi curiosidade a explicar depois.
Era isso, e só isso. O motor agora expõe `expectancia_r_liquida` e `custo_medio_em_r`, e o
`experimento.py` imprime as duas colunas — a bruta fica porque é ela que aparece em todo
estudo anterior, e trocar sem mostrar as duas tornaria impossível comparar.

### 8.2 O atrito depende só do tamanho do stop

Os contratos se cancelam entre numerador e denominador:

```
custo_R = custo_por_contrato × n  ÷  (risco_pontos × valor_ponto × n)
        = custo_por_contrato ÷ (risco_pontos × valor_ponto)
```

| | fórmula | stop mediano real | atrito |
|---|---|---|---|
| WDO | 1,24 ÷ risco_pts | 9 pontos | **0,157R** |
| WIN | 12,5 ÷ risco_pts | 325 pontos | **0,038R** |

**O WDO paga 4× o atrito do WIN em R.** Não por ser mais caro em reais — é porque opera com
stop de 9 pontos, e stop curto é o que multiplica o custo relativo.

### 8.3 O modelo de custo estava errado, e 80% dele é chute

Conferido contra a B3 e corretoras:

| | código antes | fonte | |
|---|---|---|---|
| margem WDO | R$ 250,00 | **R$ 140,00** | B3, primária |
| margem WIN | R$ 150,00 | **R$ 155,00** | B3, primária |
| emolumento WIN (ida+volta) | R$ 1,50 | **~R$ 0,50** | corretoras, secundária |
| emolumento WDO (ida+volta) | R$ 2,00 | **~R$ 2,40** | corretoras, secundária |

A margem do WDO estava 79% alta e **não muda sizing nenhum** — o limite que morde é o risco
por trade (1% de R$ 20 mil), não a margem. Corrigida por estar errada, não por mudar
resultado.

`Instrumento` agora separa **emolumento** (fato da B3), **corretagem** (escolha da
corretora, zero por padrão) e **deslize** (suposição). Num número só não dava para ver o
que vem a seguir.

### 8.4 O deslize decide o veredito, e ninguém o mediu

O deslize é **80% do custo nos dois ativos** e vale uma suposição de 1 tick por ponta.
Recalculando o líquido para outras suposições (sai de graça: o atrito não depende de
contratos):

| deslize | WDO líq. | WIN líq. |
|---|---|---|
| só emolumento | **+0,050R** | **+0,029R** |
| 0,5 tick/ponta | −0,013R | **+0,014R** |
| 1 tick/ponta *(atual)* | −0,077R | −0,001R |
| 2 tick/ponta | −0,204R | −0,032R |

*(com o pullback ligado; sem ele o padrão é o mesmo, deslocado para baixo)*

**Os dois trocam de sinal dentro da faixa plausível.** Nenhuma conclusão sobre dinheiro
neste projeto é mais firme que esse chute. Medir deslize real — comparar o preço do sinal
com o preenchimento numa conta simulada — passou a valer mais que qualquer ajuste de
limiar, porque limiar nenhum resolve um resultado que oscila com um parâmetro não medido.

### 8.5 Filtrar o atrito: hipótese REPROVADA, monotonicamente

A ideia era óbvia: `risco_pontos` existe no instante da emissão, então dá para recusar o
sinal cujo atrito seja alto demais (`custo_maximo_em_r`). A medição matou:

| corte | WDO líq. | n | WIN líq. | n |
|---|---|---|---|---|
| sem corte | −0,070R | 247 | −0,021R | 300 |
| ≤ 0,12R | −0,129R | 122 | −0,041R | 302 |
| ≤ 0,08R | −0,337R | 36 | −0,050R | 302 |
| ≤ 0,05R | *sem operação* | 0 | −0,085R | 248 |

Piora nos dois ativos e piora mais quanto mais aperta — monotônico, que é a assinatura de
efeito real. E o efeito é contra a hipótese.

**A leitura que sobrou vale mais que a hipótese:** o atrito não é desperdício a podar, é o
**preço de acesso à parte do sinal que funciona**. Stop curto é o que produz R:R alto;
cortar as operações caras corta junto a vantagem que as pagava. O caminho é extrair mais R
bruto das mesmas operações, não operar menos.

A flag `custo_maximo_em_r` fica no código, `None`, como o `vetar_contra_vizinho`.

> **Armadilha de leitura descoberta aqui:** o backtest opera uma posição por vez
> (`ocupado_ate`), então recusar um sinal **libera** o motor para pegar outro depois. Um
> filtro não produz subconjunto — ele reembaralha quais trades acontecem. Foi por isso que
> o `n` do WIN *subiu* (300→302) sob um filtro que só remove.

---

## 9. O motor não sabia comprar uma alta — e o conserto passou em um ativo só

### 9.1 O buraco, medido

O catálogo é **45 reversão · 8 continuação · 7 isolado**. Reversão numa alta é venda por
definição, então quem compra a favor da tendência é a família de continuação. Ela estava
morta: seis dos oito padrões exigem gap, e `gap_extremo_alta` pede que o range inteiro do
candle fique acima da máxima do anterior — dentro de um pregão contínuo a abertura de um
candle **é** o fechamento do anterior, e isso é aritmeticamente impossível.

Contado em 120.000 candles: linha de separação, gap tasuki e linhas brancas somam **zero
ocorrências**. Só o Strike dispara (7 a 29 vezes).

A consequência em cascata:

| | antes |
|---|---|
| detecções em tendência de ALTA (WDO) | 4.513 de baixa · **142 de alta** |
| operações contra a tendência | **WDO 92% · WIN 98%** |

Em 10/08/2026, num dia de WDO que subiu 37 pontos, o motor detectou **um** padrão de alta o
dia inteiro e emitiu **três vendas** — uma estopada, duas expiradas.

### 9.2 O conserto

`pullback_media_alta` / `pullback_media_baixa` (`padroes/continuacao.py`) — **não são do
ebook**, e se declaram assim (`fora_do_ebook=True`, para a tese não citar "ebook p.0").

Geometria: numa alta, o recuo precisa **chegar** à EMA(9) — senão não houve pullback, o
preço só andou — e **não furar** a SMA(21) com folga, senão deixou de ser respiro e virou
possível virada. Depois, um candle comprador fechando acima da média e na metade de cima
do próprio range.

As médias chegam pelo `Contexto`, não pela série: a assinatura estreita do detector é o que
impede um detector de ler candle futuro, e alargá-la para todos por causa de dois abriria
essa porta.

Detecções de compra em tendência de alta: **142 → 1.632** no WDO, **88 → 2.026** no WIN. A
razão baixa:alta caiu de 32:1 para 2,8:1.

### 9.3 O veredito: NÃO adotado

Produção de verdade (`PADRAO`), walk-forward de 4 janelas:

| | bruto | LÍQUIDO | Δ líq. | n | dinheiro | janelas que melhoraram |
|---|---|---|---|---|---|---|
| WDO produção | +0,077R | −0,080R | | 238 | −R$ 2.488 | |
| WDO + pullback | +0,080R | **−0,077R** | **+0,003** | 299 | −R$ 3.025 | **2/3** |
| WIN produção | +0,001R | −0,037R | | 294 | −R$ 722 | |
| WIN + pullback | +0,037R | **−0,001R** | **+0,036** | 487 | **+R$ 1.695** | **3/3** |

**No WIN é forte**: +0,036R líquido, melhora nas três janelas, `n` quase dobra, e o dinheiro
vira positivo. **No WDO é nada**: +0,003R é ruído, uma das três janelas piora, e o dinheiro
fica pior porque opera mais com líquido ainda negativo.

Pela regra de §0.1 — *só adota se aparecer nos dois ativos* — **a flag fica desligada**
(`padroes_desligados` já traz os dois). Não vou abrir exceção porque a hipótese é minha; foi
essa regra que reprovou o veto do vizinho e o peso de janela.

O que a assimetria sugere, e ainda **não** está medido: o ganho bruto do pullback foi 12×
maior no WIN (+0,036 contra +0,003). Não é artefato de custo — é o detector funcionando
melhor no índice que no dólar. Hipótese razoável: o dólar intraday reverte mais e o índice
tende mais. Testável, e não testada.

### 9.4 O que fazer com isso

O pullback não torna nada lucrativo — nem o WIN, que chega a −0,001R (empate). Mas ele é a
primeira mudança em duas sessões que move o **bruto** de forma consistente num ativo, e o
bruto é o único lugar de onde pode sair vantagem: §8.5 mostrou que mexer no atrito só piora.

Fila, em ordem de valor:

1. **Medir o deslize real.** §8.4 — os dois ativos trocam de sinal dentro da faixa plausível.
   Nenhuma conclusão sobre dinheiro é mais firme que esse chute.
2. **Entender por que o pullback funciona no WIN e não no WDO.** A resposta provavelmente
   vale mais que o próprio detector.
3. Só então: mais entradas a favor (reteste de rompimento, bandeira).


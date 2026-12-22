# llms.txt do Renanzinho — como publicar e o que trocar

Rascunho pronto em `llms.txt`, montado a partir do teste de compra de 21/12/2026. Ele já está no formato do padrão llms.txt (título, resumo, seções com links) e só afirma o que o site mostrou no teste. Antes de publicar, troque os pontos abaixo.

## Trocar antes de publicar (dados reais)

- [ ] **Preços e horários reais**: o rascunho não lista preços de propósito — ele manda a IA confirmar preço, horário e vagas na página na hora da compra. Isso evita preço desatualizado. Se quiser, adicione uma seção "Preços" com os valores reais por rota e sentido.
- [ ] **WhatsApp real**: o site mostrava (41) 99999-9999 no teste, que parece placeholder. Coloque o número real na seção Contato do llms.txt e no site.
- [ ] **Ilha do Mel**: no teste, o calendário não tinha nenhuma data em dez/2026 e jan/2027. Quando houver saídas, vale dizer os dias da semana na seção Rotas.
- [ ] **Antonina**: no teste, só domingos apareciam e a consulta de disponibilidade falhou com erro técnico. Depois de corrigir, confirme os dias reais na seção Rotas.
- [ ] **Pontos de embarque**: o rascunho não cita locais de embarque porque o teste não os mostrou. Adicione o ponto de embarque de cada cidade — é a informação que o passageiro mais procura.
- [ ] **Domínio final**: os links apontam para `taxi-nautico-teste.web.app`. Ao sair do ambiente de teste, troque pelo domínio definitivo.

## Publicar no Firebase Hosting

1. Coloque o arquivo `llms.txt` na pasta pública do projeto (a mesma do `index.html`, geralmente `public/`).
2. Faça o deploy normalmente (`firebase deploy --only hosting`).
3. Confira o resultado: abra `https://taxi-nautico-teste.web.app/llms.txt` no navegador. Tem que aparecer o texto puro do arquivo.

## Atenção: o comportamento atual da URL

Em 21/12/2026, abrir `/llms.txt` devolvia a página inicial do site (o fallback de SPA do Firebase), porque o arquivo ainda não existia. Arquivos estáticos na pasta pública têm prioridade sobre o rewrite, então depois do deploy a URL deve passar a devolver o texto. Se continuar vindo a página inicial, confira se o `llms.txt` ficou mesmo na pasta pública que vai pro deploy e se não há um rewrite capturando `**` antes dos arquivos estáticos.

Teste rápido no terminal:

```
curl -I https://taxi-nautico-teste.web.app/llms.txt
```

O ideal é `Content-Type: text/plain` (ou `text/markdown`), não `text/html`.

## Depois de publicar

- Vale adicionar também um `robots.txt` simples apontando o sitemap, se ainda não houver.
- Quando os preços reais entrarem no site, me chama que eu confiro o llms.txt no ar e testo se uma IA consegue seguir o passo a passo dele até o pagamento.

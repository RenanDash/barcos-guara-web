---
name: dialogo-com-x
description: Cria e refatora diálogos neste projeto usando X no canto superior direito para fechar, sem botão separado de Cancelar ou Voltar.
---

# Diálogos com X para fechar

Use este padrão sempre que criar ou refatorar um diálogo neste projeto.

## Padrão visual e de interação

- Coloque um botão de fechar com ícone X no canto superior direito do cabeçalho.
- Não adicione botões "Cancelar" ou "Voltar" apenas para fechar ou sair do diálogo. O X cumpre essa função.
- Em fluxos de reserva com várias etapas, não adicione botões "Voltar" entre as etapas; considere que o usuário pode voltar pelo botão de navegação do celular.
- Mantenha no rodapé a ação principal do fluxo, como "Ver viagens" ou "Salvar".
- Use as classes existentes `booking-dialog__close` e `booking-dialog--closable` e os estilos de `src/index.css`; não duplique o CSS do botão.
- Use um `<button type="button">` acessível, com `aria-label` descritivo e o SVG do X marcado `aria-hidden="true"`.
- Ao fechar, execute o mesmo encerramento/limpeza de estado que o fluxo requer. Mantenha o tratamento de `onCancel` para que o Escape também sincronize o estado React.
- Adapte o botão ao cabeçalho existente do diálogo; preserve espaçamento responsivo e evite sobrepor o título ou a descrição.

## Verificação

Confira no código que o X fecha o diálogo e que não sobrou um botão secundário de cancelamento/volta usado apenas para dispensá-lo. Rode o build e os testes direcionados disponíveis para alterações de interface.

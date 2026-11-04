do $$
begin
  if not exists (
    select 1
    from auth.users
    where email = 'teste@manager.barcos-guara.invalid'
  ) then
    raise exception 'Crie primeiro o usuário teste@manager.barcos-guara.invalid em Authentication > Users.';
  end if;
end;
$$;

insert into public.clients (slug, data)
values (
  'renanzinho',
  '{
    "slug": "renanzinho",
    "name": "Renanzinho",
    "title": "Táxi Náutico Renanzinho (Demonstração)",
    "subtitle": "Rota Guaraqueçaba a Paranaguá",
    "description": "Dados demonstrativos para testar o sistema. Confirme horários, valores e demais informações antes de aceitar reservas reais.",
    "capacity": 8,
    "image": "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1200&q=80",
    "city": "Demonstração",
    "schedule": []
  }'::jsonb
)
on conflict (slug) do update
set data = excluded.data;

insert into public.companies (client_slug, data)
values (
  'renanzinho',
  '{
    "slugCliente": "renanzinho",
    "nome": "Renanzinho (Demonstração)",
    "razaoSocial": null,
    "nomeProprietario": null,
    "telefone": null,
    "whatsapp": null,
    "email": null,
    "documento": null,
    "endereco": null,
    "cidade": "Demonstração",
    "estado": null,
    "cep": null,
    "situacao": "ativa",
    "relacionamentoIniciadoEm": null,
    "relacionamentoEncerradoEm": null,
    "contratoIniciadoEm": null,
    "contratoEncerradoEm": null,
    "receitaBrutaAcumulada": null,
    "despesasOperacionaisAcumuladas": null,
    "lucroLiquidoAcumulado": null,
    "viagensConcluidas": null,
    "ultimaViagemEm": null,
    "observacoes": "Dados fictícios de demonstração."
  }'::jsonb
)
on conflict (client_slug) do update
set data = excluded.data;

insert into public.boats (id, client_slug, name, capacity)
values ('barco-renanzinho-teste', 'renanzinho', 'Barco de teste', 8)
on conflict (id) do update
set client_slug = excluded.client_slug,
    name = excluded.name,
    capacity = excluded.capacity;

insert into public.schedules (client_slug, config)
values (
  'renanzinho',
  '{
    "weekly": [
      {
        "id": "viagem-diaria-teste",
        "route": "Guaraqueçaba → Paranaguá",
        "departure": "09:00",
        "price": "R$ 1,00",
        "boatId": "barco-renanzinho-teste",
        "boatName": "Barco de teste",
        "capacity": 8,
        "daysOfWeek": [0, 1, 2, 3, 4, 5, 6]
      }
    ],
    "tours": [],
    "special": []
  }'::jsonb
)
on conflict (client_slug) do update
set config = excluded.config,
    updated_at = now();

insert into public.manager_profiles (user_id, client_slug)
select id, 'renanzinho'
from auth.users
where email = 'teste@manager.barcos-guara.invalid'
on conflict (user_id) do update
set client_slug = excluded.client_slug;

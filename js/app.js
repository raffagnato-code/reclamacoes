import { firebaseConfig } from './config.js';
import { criarDados, Aviso } from './dados.js';
import * as R from './regras.js';
import { ACOES, INSTRUCAO, montarTexto } from './ia.js';

const $ = (s, e = document) => e.querySelector(s), app = $('#app'), dlg = $('#dlg');
const e = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const demo = !firebaseConfig.apiKey;
let banco, D, paradas = [];
const S = { eu: null, cfg: R.comPadrao(null), abertas: null, fechadas: null, confs: null, usuarios: [], eventos: null, evNum: null, busca: '', fLoja: '', fResp: '', fPrio: '', ia: {}, nova: null, leitura: null, entrada: [] };
// Uma leitura automática bem-sucedida vale como conferência.
const ultConf = () => Math.max(S.confs?.[0]?.em || 0, S.leitura?.ativa ? S.leitura.ultimaOk || 0 : 0);
const alertasAgora = () => R.alertas(S.abertas || [], S.cfg, ultConf(), Date.now(), S.entrada, S.leitura);
const dir = () => S.eu?.perfil === 'diretoria';

// ---------- Avisos e janelas ----------
let relAviso;
function avisar(t, mal) { const a = $('#aviso'); a.textContent = t; a.className = 'on' + (mal ? ' mal' : ''); clearTimeout(relAviso); relAviso = setTimeout(() => a.className = '', mal ? 7000 : 3500); }
const ERROS = {
  'auth/invalid-credential': 'E-mail ou senha incorretos.', 'auth/wrong-password': 'E-mail ou senha incorretos.', 'auth/user-not-found': 'E-mail ou senha incorretos.', 'auth/weak-password': 'Senha fraca.', 'auth/unauthorized-domain': 'Este endereço não está autorizado no Firebase.', 'auth/invalid-email': 'E-mail inválido.', 'auth/too-many-requests': 'Muitas tentativas. Aguarde alguns minutos.',
  'auth/user-disabled': 'Este acesso foi desativado.', 'auth/network-request-failed': 'Sem conexão com a internet.', 'auth/email-already-in-use': 'Este e-mail já tem um login neste projeto.',
  'permission-denied': 'Seu perfil não tem permissão para isto.', 'resource-exhausted': 'A cota gratuita de hoje acabou. O serviço volta quando ela renovar.', 'unavailable': 'Sem conexão com o banco de dados. Nada foi salvo.'
};
const traduz = x => x instanceof Aviso ? x.message : ERROS[x?.code] || ERROS[String(x?.code).replace('firestore/', '')] || `Não foi possível concluir. ${x?.message || ''}`;
async function fazer(fn, ok, bt) {
  if (bt) bt.disabled = true;
  try { await fn(); if (ok) avisar(ok); return true; } catch (x) { if (!(x instanceof Aviso)) console.error(x); avisar(traduz(x), true); return false; } finally { if (bt) bt.disabled = false; }
}
function janela(titulo, corpo, botao, aoSalvar, ok = 'Registrado.') {
  dlg.innerHTML = `<form><h2>${e(titulo)}</h2>${corpo}<div class="acoes"><button type="button" class="bt" data-a="fechar">Cancelar</button>${botao ? `<button class="bt p">${e(botao)}</button>` : ''}</div></form>`;
  $('form', dlg).onsubmit = async ev => { ev.preventDefault(); if (aoSalvar && await fazer(() => aoSalvar(lerForm(ev.target)), ok, ev.submitter)) dlg.close(); };
  if (!dlg.open) dlg.showModal();
}
function lerForm(f) { const o = {}; for (const x of f.elements) { if (!x.name) continue; if (x.type === 'radio') { if (x.checked) o[x.name] = x.value; else o[x.name] ??= ''; } else o[x.name] = x.type === 'checkbox' ? x.checked : x.value; } return o; }

// ---------- Peças ----------
const paraInput = t => t ? new Date(t - new Date(t).getTimezoneOffset() * 60e3).toISOString().slice(0, 16) : '';
const deInput = v => v ? +new Date(v) : 0;
const campo = (n, rot, v = '', x = '') => `<div class="campo"><label for="c-${n}">${rot}</label><input id="c-${n}" name="${n}" value="${e(v)}" ${x}></div>`;
const area = (n, rot, v = '', dica = '', x = '') => `<div class="campo"><label for="c-${n}">${rot}</label><textarea id="c-${n}" name="${n}" ${x}>${e(v)}</textarea>${dica ? `<p class="dica">${dica}</p>` : ''}</div>`;
const ops = (l, v) => l.map(o => Array.isArray(o) ? o : [o, o]).map(([k, t]) => `<option value="${e(k)}" ${k === v ? 'selected' : ''}>${e(t)}</option>`).join('');
const escolha = (n, rot, l, v = '', vazio = 'Não identificado') => `<div class="campo"><label for="c-${n}">${rot}</label><select id="c-${n}" name="${n}">${vazio === null ? '' : `<option value="">${vazio}</option>`}${ops(v && !l.some(o => (Array.isArray(o) ? o[0] : o) === v) ? [...l, v] : l, v)}</select></div>`;
const simNao = (n, rot) => `<div class="campo"><span class="rot">${rot}</span><label style="display:inline;font-weight:400;margin-right:24px"><input type="radio" name="${n}" value="s">Sim</label><label style="display:inline;font-weight:400"><input type="radio" name="${n}" value="n">Não</label></div>`;
const ativos = () => S.usuarios.filter(u => u.ativo && u.perfil !== 'robo');
const todas = () => { const m = new Map((S.fechadas || []).map(r => [r.numero, r])); (S.abertas || []).forEach(r => m.set(r.numero, r)); return [...m.values()].filter(r => !r.arquivada); };
const urgencia = r => { const p = R.prazoVigente(r); return Math.min(p?.em || Infinity, !r.solucaoEmpresaEm && !r.avaliacao ? r.prazoResolucao : Infinity); };

function item(r) {
  const t = Date.now(), c = R.semaforo(r, S.cfg, t), u = urgencia(r);
  const q = r.encerrada ? (r.avaliacao ? 'Nota ' + r.avaliacao.nota : 'Sem avaliação') : u < Infinity ? R.distancia(u, t) : R.SITUACOES[r.situacao];
  return `<a class="item" href="#r-${e(r.numero)}"><span class="bola ${c}" title="${R.NOMES_SEMAFORO[c]}"></span><div><h3>${e(r.categoria || 'Motivo a confirmar')}${r.produto ? ' · ' + e(r.produto) : ''}</h3>
<p class="meta">${['critica', 'alta'].includes(r.prioridade) ? `<span class="tag ${r.prioridade}">${R.PRIORIDADES[r.prioridade]}</span>` : ''}${e(r.loja || 'Loja a identificar')} · nº ${e(r.numero)} · ${e(r.responsavelNome || 'sem responsável')}</p></div>
<div class="q ${c}">${q}<small>${r.replicaPendente && !r.encerrada ? 'Réplica sem resposta' : R.NOMES_SEMAFORO[c]}</small></div></a>`;
}
const lista = l => l.length ? `<div class="lista">${l.map(item).join('')}</div>` : '<p class="vazio">Nenhuma reclamação aqui.</p>';

// ---------- Telas ----------
const T = {};
T.inicio = () => {
  const l = todas(), t = Date.now(), ab = l.filter(r => !r.encerrada && !r.avaliacao).sort((a, b) => urgencia(a) - urgencia(b)).slice(0, 6);
  const cor = { atrasadas: 'vermelho', negativas: 'vermelho', proximas: 'amarelo', providencias: 'azul', resolvidas: 'verde' };
  return `<div class="topo"><h1>Olá, ${e(S.eu.nome.split(' ')[0])}</h1><a class="bt p" href="#nova">Nova reclamação</a></div>${faixaConf()}${S.entrada.length ? `<section class="bloco"><h2>Chegou do Reclame Aqui (${S.entrada.length})</h2>${listaEntrada()}</section>` : ''}
<div class="duas"><section><h2>Resolver primeiro</h2>${lista(ab)}</section><section><h2>Situação geral</h2><div class="cartoes">${Object.entries(R.FILTROS).map(([k, [n, f]]) => { const q = l.filter(r => f(r, S.cfg, t)).length; return `<a href="#lista-${k}" class="${q ? cor[k] || '' : 'zero'}"><b>${q}</b><span>${n}</span></a>`; }).join('')}</div><p class="dica">Encerradas: somente as dos últimos 6 meses.</p></section></div>`;
};
function faixaConf() {
  const u = S.confs?.[0], a = R.conferenciaAtrasada(ultConf(), S.cfg, Date.now()), lt = S.leitura;
  return `<div class="conf ${a ? 'mal' : ''}"><p>${lt?.ativa ? (R.leituraParada(lt, Date.now()) ? '<b>A leitura automática parou. Confira o site manualmente.</b> ' : `Leitura automática: ${R.dataHora(lt.ultimaOk)}. `) : ''}${a ? `<b>A conferência das ${R.hora(a)} não foi registrada.</b> ` : ''}${u ? `Última conferência do Reclame Aqui: ${R.dataHora(u.em)}, por ${e(u.autorNome)}.` : 'Nenhuma conferência do Reclame Aqui registrada.'} <span class="dica">O que mudou no site depois disso ainda não está aqui.</span></p><a class="bt" href="#conferencia">Registrar conferência</a></div>`;
}
function listaEntrada() {
  return `<div class="lista">${[...S.entrada].sort((a, b) => b.atualizadaEm - a.atualizadaEm).map(x => `<div class="tarefa"><div><b>${achar(x.numero) ? 'Novidade' : 'Nova'}: ${e(x.titulo || 'nº ' + x.numero)}</b><p class="meta">nº ${e(x.numero)} · ${e(x.situacao)} · ${R.dataHora(x.atualizadaEm)}</p></div><button class="bt" data-a="abrirEntrada" data-id="${e(x.numero)}">Conferir</button></div>`).join('')}</div>`;
}
function painelEntrada(r) {
  const en = S.entrada.find(x => x.numero === r.numero);
  if (!en || !S.eventos) return '';
  const n = R.novidades(en, r, S.eventos), vazio = !n.interacoes.length && !n.avaliacao;
  return `<section class="bloco painel"><h2>Chegou do Reclame Aqui</h2>${r.encerrada && !vazio ? '<p>Reabra o atendimento para registrar.</p>' : ''}${vazio ? `<p>Situação no site: ${e(en.situacao)}. Tudo o que é público já está no histórico.</p>` : `<ol class="linha">${n.interacoes.map(i => `<li class="${i.tipo === 'replica' ? 'con' : 'pub'}"><header><h3>${i.tipo === 'replica' ? 'Réplica do consumidor' : 'Resposta da empresa'}</h3><small>${R.dataHora(i.quando)}</small></header><p>${e(i.texto)}</p></li>`).join('')}${n.avaliacao ? `<li class="con"><header><h3>Avaliação: nota ${e(n.avaliacao.nota)}</h3></header><p>${e(n.avaliacao.comentario)}</p></li>` : ''}</ol>`}
<div class="acoes">${vazio ? '<button class="bt p" data-a="limparEntrada">Marcar como conferido</button>' : r.encerrada ? '' : `<button class="bt p" data-a="registrarEntrada">${n.interacoes.length ? 'Registrar no histórico' : 'Registrar avaliação'}</button>`}</div></section>`;
}
T.lista = f => {
  const F = { todas: ['Todas', () => true], ...R.FILTROS, encerradas: ['Encerradas', r => r.encerrada] };
  f = F[f] ? f : 'todas';
  return `<div class="topo"><h1>Reclamações</h1><a class="bt p" href="#nova">Nova reclamação</a></div>
<div class="filtros"><input id="busca" type="search" aria-label="Buscar" placeholder="Buscar por número, cliente, pedido ou texto" value="${e(S.busca)}">
<select id="fLoja" aria-label="Loja"><option value="">Todas as lojas</option>${ops([...S.cfg.lojas, ['-', 'Sem loja identificada']], S.fLoja)}</select>
<select id="fResp" aria-label="Responsável"><option value="">Todos os responsáveis</option>${ops([...S.usuarios.filter(u => u.perfil !== 'robo').map(u => [u.id, u.nome]), ['-', 'Sem responsável']], S.fResp)}</select>
<select id="fPrio" aria-label="Prioridade"><option value="">Todas as prioridades</option>${ops(Object.entries(R.PRIORIDADES), S.fPrio)}</select></div>
<nav class="rapidos" aria-label="Filtros rápidos">${Object.entries(F).map(([k, [n]]) => `<a href="#lista-${k}" ${k === f ? 'aria-current="true"' : ''}>${n}</a>`).join('')}</nav><div id="res" data-f="${f}">${resultado(f, F)}</div>`;
};
function resultado(f, F = { todas: ['', () => true], ...R.FILTROS, encerradas: ['', r => r.encerrada] }) {
  const t = Date.now(), b = S.busca.trim().toLowerCase();
  const l = todas().filter(r => F[f][1](r, S.cfg, t) && (!S.fLoja || r.loja === (S.fLoja === '-' ? '' : S.fLoja)) && (!S.fResp || r.responsavelUid === (S.fResp === '-' ? '' : S.fResp)) && (!S.fPrio || r.prioridade === S.fPrio)
    && (!b || [r.numero, r.consumidor, r.pedido, r.descricao, r.produto, r.categoria, r.loja].join(' ').toLowerCase().includes(b)))
    .sort((a, c) => (a.encerrada - c.encerrada) || (urgencia(a) - urgencia(c)) || (c.publicadaEm - a.publicadaEm));
  return `<p class="meta">${l.length} ${l.length === 1 ? 'reclamação' : 'reclamações'}</p>${lista(l)}${/^\d{5,12}$/.test(b) && !l.length ? '<button class="bt" data-a="acharAntiga">Procurar também nas mais antigas</button>' : ''}`;
}
T.nova = () => {
  const n = S.nova;
  if (!n) return `<div class="topo"><h1>Nova reclamação</h1></div><div class="duas"><form data-f="ler">${area('bruto', 'Cole aqui a reclamação copiada do Reclame Aqui', '', 'Na página da reclamação, selecione tudo desde o título até o fim do texto, inclusive a data e o ID.', 'style="min-height:300px"')}
<div class="acoes"><button class="bt p">Ler e preencher</button><button type="button" class="bt" data-a="manual">Preencher à mão</button></div></form><section class="painel"><h2>O que acontece depois</h2><p>O aplicativo lê o texto no próprio aparelho e preenche o que reconhecer: número, data, link, pedido, loja, produto e motivo.</p><p>Você confere tudo antes de salvar. O que não for reconhecido fica marcado para confirmar.</p><p>Se a loja não for identificada, a reclamação entra em triagem.</p></section></div>`;
  const falta = k => n[k] ? '' : ' <span class="dica">a confirmar</span>', P = n.publicadaEm;
  return `<div class="topo"><h1>Confira os dados</h1><button class="lk" data-a="recomecar">Colar outro texto</button></div>${n.temInteracoes ? '<div class="alerta">O texto colado também tem respostas ou réplicas. Só a reclamação original foi aproveitada. Depois de salvar, registre as demais na ficha.</div>' : ''}
<form data-f="criar"><div class="g2">${campo('numero', 'Número (ID)' + falta('numero'), n.numero, 'inputmode="numeric" required')}${campo('publicadaEm', 'Publicada em' + falta('publicadaEm'), paraInput(P), 'type="datetime-local" required')}${campo('link', 'Link original' + falta('link'), n.link, 'type="url"')}
${campo('consumidor', 'Nome do consumidor' + falta('consumidor'), n.consumidor)}${campo('pedido', 'Número do pedido' + falta('pedido'), n.pedido)}${escolha('loja', 'Loja de origem', S.cfg.lojas, n.loja, 'Não identificada (triagem)')}
${escolha('produto', 'Produto', S.cfg.produtos, n.produto)}${escolha('fornecedor', 'Fornecedor', S.cfg.fornecedores, n.fornecedor)}${escolha('categoria', 'Motivo principal', S.cfg.categorias, n.categoria)}
${escolha('categoria2', 'Motivo secundário', S.cfg.categorias, n.categoria2, 'Nenhum')}${escolha('setor', 'Setor envolvido', S.cfg.setores, n.setor)}${escolha('prioridade', 'Prioridade', Object.entries(R.PRIORIDADES), n.prioridade || 'normal', null)}
${escolha('responsavelUid', 'Responsável', ativos().map(u => [u.id, u.nome]), S.eu.uid, 'Definir depois')}</div>
${area('descricao', 'Descrição original', n.descricao, '', 'style="min-height:200px" required')}${area('obs', 'Observações internas', '', 'Não aparecem em respostas nem são enviadas à IA.')}
<p class="dica">Motivo e prioridade são sugestões automáticas. Os prazos contam a partir da data de publicação.</p><button class="bt p">Salvar reclamação</button></form>`;
};

const achar = n => todas().find(r => r.numero === n) || (S.antiga?.numero === n ? S.antiga : null);
T.r = num => {
  const r = achar(num);
  if (!r) return S.abertas && S.fechadas ? '<p class="vazio">Reclamação não encontrada. <a href="#lista">Ver todas</a></p>' : '<p class="carregando">Carregando…</p>';
  if (S.evNum !== num) { S.evNum = num; S.eventos = null; S.ia = {}; S.pararEv?.(); S.pararEv = D.ouvirEventos(num, l => { S.eventos = l; pintar(); }, erroLeitura); }
  const t = Date.now(), c = R.semaforo(r, S.cfg, t), ab = !r.encerrada;
  const px = proximo(r, t);
  const pz = (nome, em, feito, txt) => { const k = feito ? (/atraso/.test(txt) ? 'amarelo' : 'feito') : !em || !ab ? '' : em < t ? 'vermelho' : em - t <= S.cfg.prazos.aviso * R.HORA ? 'amarelo' : 'corre'; return `<div class="${k}"><span>${nome}</span><b>${feito ? txt : em && ab ? R.distancia(em, t) : '—'}</b><span>${feito ? '' : em ? R.dataHora(em) : 'Nenhuma pendente'}</span></div>`; };
  const dd = (k, v) => `<dt>${k}</dt><dd class="${v ? '' : 'falta'}">${e(v) || 'a confirmar'}</dd>`;
  const tar = r.tarefas.filter(x => !x.feitaEm);
  return `<div class="topo"><div><p class="meta">nº ${e(r.numero)} · publicada em ${R.dataHora(r.publicadaEm)}</p><h1>${e(r.categoria || 'Motivo a confirmar')}</h1><p class="meta"><span class="bola ${c}" style="display:inline-block;vertical-align:-2px;margin-right:6px"></span>${R.NOMES_SEMAFORO[c]} · ${R.SITUACOES[r.situacao]} · Prioridade ${R.PRIORIDADES[r.prioridade].toLowerCase()}</p></div>
<div class="acoes">${/^https:\/\//.test(r.link) ? `<a class="bt" href="${e(r.link)}" target="_blank" rel="noopener noreferrer">Abrir no Reclame Aqui</a>` : ''}</div></div>
<div class="prazos">${pz('Primeira resposta', r.prazoResposta, r.respondidaEm, r.respondidaEm > r.prazoResposta ? 'Feita com atraso' : 'Feita no prazo')}${pz('Resposta à réplica', r.prazoReplica, false)}${pz('Resolução', r.avaliacao ? 0 : r.prazoResolucao, r.solucaoEmpresaEm, 'Solução informada')}</div>
${px ? `<div class="prox"><p>${px[0]}</p>${px[1] ? `<button class="bt" data-a="${px[1]}">${px[2]}</button>` : ''}</div>` : ''}
<div class="duas"><div>
${painelEntrada(r)}${ab ? assistente(r) : ''}
<section class="bloco"><h2>Histórico</h2><p class="meta" style="margin-bottom:12px">Fundo colorido: público no Reclame Aqui. Fundo branco: registro interno.</p>${S.eventos ? `<ol class="linha">${[...S.eventos].sort((a, b) => b.quando - a.quando || b.em - a.em).map(x => `<li class="${['replica', 'reclamacao', 'avaliacao'].includes(x.tipo) ? 'con' : R.PUBLICOS.includes(x.tipo) ? 'pub' : ''}"><header><h3>${R.TIPOS[x.tipo] || e(x.tipo)}</h3><small>${R.dataHora(x.quando)}</small></header><p>${e(x.texto)}</p>${/^https:\/\//.test(x.link || '') ? `<a href="${e(x.link)}" target="_blank" rel="noopener noreferrer">Abrir documento</a><br>` : ''}<small>Registrado por ${e(x.autorNome)} em ${R.dataHora(x.em)}</small></li>`).join('')}</ol>` : '<p class="carregando">Carregando…</p>'}</section></div>
<div>${ab ? `<section class="bloco"><h2>Registrar</h2><div class="acoes">${[['resposta', 'Resposta publicada'], ['replica', 'Réplica recebida'], ['providencia', 'Providência'], ['compromisso', 'Compromisso'], ['contato', 'Contato interno'], ['documento', 'Documento'], ['solucao', 'Solução'], ['pedido', 'Pedido de avaliação'], ['avaliacao', 'Avaliação recebida'], ['moderacao', 'Pedido de moderação']].filter(([k]) => !(r.avaliacao && ['avaliacao', 'pedido', 'solucao'].includes(k))).map(([k, n]) => `<button class="bt" data-a="${k}">${n}</button>`).join('')}</div></section>` : ''}
${tar.length ? `<section class="bloco"><h2>A fazer</h2>${tar.map(x => `<div class="tarefa"><div>${e(x.texto)}<p class="meta">${x.tipo === 'compromisso' ? 'Compromisso' : 'Providência'} · ${R.distancia(x.prazo, t)}</p></div>${ab ? `<button class="bt" data-a="concluir" data-id="${e(x.id)}">Concluir</button>` : ''}</div>`).join('')}</section>` : ''}
<section class="bloco painel"><h2>Dados do caso</h2><dl>${dd('Consumidor', r.consumidor)}${dd('Pedido', r.pedido)}${dd('Loja', r.loja)}${dd('Produto', r.produto)}${dd('Fornecedor', r.fornecedor)}${dd('Setor', r.setor)}${dd('Responsável', r.responsavelNome)}<dt>2º motivo</dt><dd>${e(r.categoria2 || 'Nenhum')}</dd></dl>${r.obs ? `<p class="rot" style="margin-top:14px">Observações internas</p><p style="white-space:pre-wrap">${e(r.obs)}</p>` : ''}
${r.avaliacao ? `<p class="rot" style="margin-top:14px">Avaliação: nota ${r.avaliacao.nota}</p><p>${r.avaliacao.resolvido ? 'Solução reconhecida' : 'Solução não reconhecida'} pelo consumidor. ${r.avaliacao.voltaria ? 'Voltaria' : 'Não voltaria'} a fazer negócio.${r.avaliacao.motivo ? '<br>Motivo interno: ' + e(r.avaliacao.motivo) : ''}</p>` : r.solucaoEmpresaEm ? '<p style="margin-top:14px">Solução informada pela empresa; ainda não confirmada pelo consumidor.</p>' : ''}
<div class="acoes" style="margin-top:14px"><button class="bt" data-a="editar">Corrigir dados</button>${dir() || !r.responsavelUid ? '<button class="bt" data-a="responsavel">Definir responsável</button>' : ''}${dir() && ab ? '<button class="bt" data-a="prazo">Mudar prazo</button>' : ''}${ab ? '<button class="bt" data-a="encerrar">Encerrar</button>' : '<button class="bt" data-a="reabrir">Reabrir</button>'}${dir() ? '<button class="bt r" data-a="arquivar">Arquivar</button>' : ''}</div></section></div></div>`;
};
function proximo(r, t) {
  if (r.encerrada) return null;
  if (r.avaliacao) return ['O consumidor já avaliou. Encerre o atendimento.', 'encerrar', 'Encerrar'];
  if (r.replicaPendente) return ['O consumidor respondeu. Publique a resposta no Reclame Aqui e registre aqui.', 'resposta', 'Registrar resposta'];
  if (!r.respondidaEm) return ['Falta a primeira resposta. Publique no Reclame Aqui e registre aqui.', 'resposta', 'Registrar resposta'];
  if (!r.solucaoEmpresaEm) return ['Resolva o caso e registre a solução quando ela estiver confirmada.', 'solucao', 'Registrar solução'];
  const p = R.podePedirAvaliacao(r, t);
  return p.ok ? ['Solução confirmada. Peça a avaliação no Reclame Aqui.', 'pedido', 'Registrar pedido'] : ['Aguardando a avaliação do consumidor.', 'avaliacao', 'Registrar avaliação'];
}
const iaLigada = () => banco.temIA && S.cfg.ia.ativa;
function assistente(r) {
  const x = S.ia, on = iaLigada(), acoes = Object.entries(ACOES).filter(([k]) => (k !== 'replica' || r.teveReplica) && (k !== 'negativa' || R.negativa(r)) && (k !== 'resposta' || !r.respondidaEm));
  return `<section class="bloco painel" id="assist"><h2>Preparar resposta</h2>
${on ? `<div class="campo"><label for="ia-fatos">Fatos confirmados que a resposta pode citar</label><textarea id="ia-fatos" data-ia="fatos" style="min-height:80px">${e(x.fatos)}</textarea><p class="dica">Sem dados pessoais. A IA não recebe os registros internos.</p></div><div class="acoes" style="margin-bottom:16px">${acoes.map(([k, a]) => `<button class="bt" data-a="ia" data-k="${k}" ${x.ocupada ? 'disabled' : ''}>${a[0]}</button>`).join('')}</div>${x.ocupada ? '<p role="status">A IA está escrevendo…</p>' : ''}`
    : `<p>${demo ? 'A IA não funciona na demonstração.' : 'A IA está desligada.'} Use um modelo e complete os trechos entre colchetes.</p>`}
${x.analise ? `<div class="campo"><p class="rot">${e(x.titulo)}</p><div class="pre">${e(x.analise)}</div><p class="dica">Sugestão da IA. Confira antes de usar.</p></div>` : ''}
<div class="campo"><label for="ia-modelo">Modelo de resposta</label><select id="ia-modelo"><option value="">Escolher modelo</option>${S.cfg.modelos.map((m, i) => `<option value="${i}">${e(m.nome)}</option>`).join('')}</select></div>
<div class="campo"><label for="ia-texto">Resposta para revisar</label><textarea id="ia-texto" data-ia="texto" style="min-height:220px">${e(x.texto)}</textarea></div><div id="checa">${checagem(r)}</div>
<div class="acoes"><button class="bt p" data-a="copiar">Copiar resposta</button><button class="bt" data-a="resposta" data-usar="1">Já publiquei: registrar</button></div></section>`;
}
function checagem(r) {
  if (!S.ia.texto) return '';
  const c = R.conferirResposta(S.ia.texto, r), b = (l, k, n) => l.length ? `<div class="alerta ${k}"><b>${n}</b><ul>${l.map(x => `<li>${e(x)}</li>`).join('')}</ul></div>` : '';
  return b(c.graves, 'mal', 'Corrija antes de copiar') + b(c.avisos, '', 'Confira');
}
T.pendencias = () => {
  const g = alertasAgora();
  return `<div class="topo"><h1>Pendências</h1></div>${g.length ? g.map(x => `<section class="bloco"><h2>${e(x.titulo)}${x.lista.length ? ` (${x.lista.length})` : ''}</h2>${x.id === 'conf' || x.id === 'leitura' ? faixaConf() : x.id === 'entrada' ? listaEntrada() : lista(x.lista)}</section>`).join('') : '<p class="vazio">Nenhuma pendência nos dados registrados aqui. Confira o Reclame Aqui para saber se há novidades.</p>'}`;
};
T.conferencia = () => `<div class="topo"><h1>Conferência do Reclame Aqui</h1><a class="bt" href="https://www.reclameaqui.com.br/" target="_blank" rel="noopener noreferrer">Abrir Reclame Aqui</a></div><div class="duas"><form data-f="conferir"><p>Abra a página da empresa, veja o que mudou e registre. Horários de hoje: ${S.cfg.conferencias.join(', ') || 'nenhum configurado'}.</p><div class="g2">${campo('novas', 'Novas reclamações', '0', 'type="number" min="0" required')}${campo('interacoes', 'Novas réplicas', '0', 'type="number" min="0" required')}${campo('avaliacoes', 'Novas avaliações', '0', 'type="number" min="0" required')}${campo('reputacao', 'Reputação exibida no site', '', 'placeholder="Ex.: Ótima, 8,2"')}</div>${area('pendencias', 'O que ainda falta lançar aqui')}<button class="bt p">Registrar conferência</button></form>
<section>${S.leitura?.reputacao?.length ? `<h2>Reputação oficial</h2><div class="lista" style="margin-bottom:28px">${S.leitura.reputacao.map(p => `<div class="tarefa"><div><b>${p.periodo === 'SEISMESES' ? '6 meses' : '12 meses'}: ${e(p.nome)} (${e(p.nota)})</b><p class="meta">Respostas ${e(p.respostas)}% · Solução ${e(p.solucao)}% · Nota ${e(p.media)} · Voltariam ${e(p.voltaria)}% · ${e(p.avaliacoes)} avaliações</p></div></div>`).join('')}</div>` : ''}<h2>Últimas conferências</h2>${S.confs?.length ? `<div class="lista">${S.confs.map(c => `<div class="item" style="grid-template-columns:minmax(0,1fr)"><div><h3>${R.dataHora(c.em)} · ${e(c.autorNome)}</h3><p class="meta">${c.novas} novas, ${c.interacoes} réplicas, ${c.avaliacoes} avaliações${c.reputacao ? ' · reputação: ' + e(c.reputacao) : ''}</p>${c.pendencias ? `<p class="meta">Falta lançar: ${e(c.pendencias)}</p>` : ''}</div></div>`).join('')}</div>` : '<p class="vazio">Nenhuma ainda.</p>'}</section></div>`;
T.config = () => {
  if (!dir()) return '<p class="vazio">Somente a diretoria acessa esta tela.</p>';
  const c = S.cfg, lin = (k, n, d = 'Um por linha.') => area(k, n, c[k].join('\n'), d), dias = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const dt = Math.floor((Date.now() - c.ultimoBackup) / R.DIA);
  return `<div class="topo"><h1>Configurações</h1></div>${c.ultimoBackup && dt < 7 ? '' : '<div class="alerta">Faz mais de 7 dias que ninguém baixa uma cópia de segurança. No plano gratuito não há cópia automática.</div>'}
<details open><summary>Usuários</summary><div><div class="lista">${S.usuarios.filter(u => u.perfil !== 'robo').map(u => `<div class="tarefa"><div><b>${e(u.nome)}</b>${u.ativo ? '' : ' <span class="tag">Desativado</span>'}<p class="meta">${e(u.email)} · ${u.perfil === 'diretoria' ? 'Diretoria' : 'Funcionário'}</p></div><button class="bt" data-a="usuario" data-id="${e(u.id)}">Alterar</button></div>`).join('')}</div><button class="bt p" style="margin-top:14px" data-a="usuario">Novo usuário</button></div></details>
<details><summary>Lojas, setores, produtos e motivos</summary><div><form data-f="cadastros"><div class="g2">${lin('lojas', 'Lojas')}${lin('setores', 'Setores')}${lin('produtos', 'Produtos')}${lin('fornecedores', 'Fornecedores')}${lin('categorias', 'Motivos de reclamação')}</div><p class="dica">Escreva o nome como o cliente costuma escrever: é assim que o aplicativo reconhece a loja e o produto no texto colado. Retirar um item da lista não muda reclamações antigas.</p><button class="bt p">Salvar cadastros</button></form></div></details>
<details><summary>Prazos e expediente</summary><div><form data-f="prazos"><div class="g2">${campo('resposta', 'Primeira resposta (horas)', c.prazos.resposta, 'type="number" min="1" required')}${campo('replica', 'Resposta à réplica (horas)', c.prazos.replica, 'type="number" min="1" required')}${campo('resolucao', 'Resolução (dias úteis)', c.prazos.resolucao, 'type="number" min="1" required')}${campo('aviso', 'Avisar quantas horas antes', c.prazos.aviso, 'type="number" min="1" required')}${campo('inicio', 'Abertura', c.expediente.inicio, 'type="time" required')}${campo('fim', 'Fechamento', c.expediente.fim, 'type="time" required')}</div>
<div class="campo"><span class="rot">Dias de trabalho</span>${dias.map((d, i) => `<label style="display:inline-block;font-weight:400;margin:6px 16px 6px 0"><input type="checkbox" name="d${i}" ${c.expediente.dias.includes(i) ? 'checked' : ''}>${d}</label>`).join('')}</div>
<div class="campo"><label style="font-weight:400"><input type="checkbox" name="ajustar" ${c.prazos.ajustar ? 'checked' : ''}>Se o prazo em horas vencer com o setor fechado, passar para depois da próxima abertura</label></div>${campo('tolerancia', 'Horas após a abertura, nesse caso', c.prazos.tolerancia, 'type="number" min="0" max="8" required')}
<div class="g2">${area('feriados', 'Feriados locais', c.feriados.map(f => f.split('-').reverse().join('/')).join('\n'), 'Um por linha, como 23/04/2027. Os feriados nacionais já estão incluídos; Carnaval e Corpus Christi não.')}${area('conferencias', 'Horários de conferência', c.conferencias.join('\n'), 'Um por linha, como 09:30.')}</div>${campo('sessaoMinutos', 'Sair sozinho após quantos minutos sem uso', c.sessaoMinutos, 'type="number" min="5" required')}<p class="dica">Vale para reclamações novas. As já cadastradas mantêm os prazos atuais.</p><button class="bt p">Salvar prazos</button></form></div></details>
<details><summary>Modelos de resposta e IA</summary><div><form data-f="modelos">${c.modelos.map((m, i) => `${campo('n' + i, 'Nome do modelo', m.nome)}${area('t' + i, 'Texto', m.texto)}`).join('')}${campo('nx', 'Novo modelo: nome')}${area('tx', 'Novo modelo: texto', '', 'Para apagar um modelo, deixe o nome vazio.')}
<div class="campo"><label style="font-weight:400"><input type="checkbox" name="ia" ${c.ia.ativa ? 'checked' : ''} ${banco.temIA ? '' : 'disabled'}>Usar IA gratuita do Google (Gemini)</label><p class="dica">${banco.temIA ? 'Na cota gratuita, o Google pode usar o texto enviado para melhorar seus produtos. Por isso o aplicativo retira dados pessoais e o funcionário confere antes de cada envio.' : 'Para ligar, siga o passo da IA nas instruções de instalação.'}</p></div>${campo('modelo', 'Versão do Gemini', c.ia.modelo)}<button class="bt p">Salvar modelos</button></form></div></details>
<details><summary>Integração com o Reclame Aqui</summary><div>${S.leitura ? `<p><b>${S.leitura.ativa ? (R.leituraParada(S.leitura, Date.now()) ? 'Parada' : 'Ligada') : 'Desligada'}.</b> Última leitura completa: ${R.dataHora(S.leitura.ultimaOk)}.</p>${S.leitura.erro ? `<div class="alerta mal">${e(S.leitura.erro)}</div>` : ''}` : '<p><b>Não contratada.</b> As reclamações são coladas à mão. Quando a empresa contratar a RA API do Reclame Aqui, siga o arquivo INTEGRACAO.txt para ligar a leitura automática.</p>'}<p class="dica">A integração só lê. As respostas continuam sendo publicadas por uma pessoa no Reclame Aqui.</p></div></details>
<details><summary>Cópia de segurança e auditoria</summary><div><p>O arquivo contém dados pessoais de clientes. Guarde em local restrito.</p><div class="acoes"><button class="bt p" data-a="backup" ${demo ? 'disabled' : ''}>Baixar cópia de segurança</button><button class="bt" data-a="auditoria">Ver alterações recentes</button></div><div id="aud"></div></div></details>`;
};

// ---------- Casca e rotas ----------
const MENU = [['inicio', 'Início'], ['lista', 'Reclamações', 'Lista'], ['nova', 'Nova reclamação', 'Nova'], ['pendencias', 'Pendências'], ['conferencia', 'Conferência'], ['config', 'Configurações', 'Ajustes']];
function rota() { const h = location.hash.slice(1) || 'inicio', i = h.indexOf('-'); return i < 0 ? [h, ''] : [h.slice(0, i), h.slice(i + 1)]; }
let rotaAtual = '', adiado = false;
function pintar(forcar) {
  if (!S.eu) return;
  const [t, arg] = rota(), mudou = location.hash !== rotaAtual, a = document.activeElement;
  // Não redesenha enquanto a pessoa digita ou preenche um formulário.
  if (!mudou && !forcar && ((a && a.closest?.('main') && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) || ['nova', 'config', 'conferencia'].includes(t) && $('main form') && S.abertas)) { adiado = true; return; }
  adiado = false; rotaAtual = location.hash;
  const tela = T[t] || T.inicio, n = alertasAgora().filter(x => x.nivel === 3).reduce((s, x) => s + (x.qtd || x.lista.length || 1), 0);
  const itens = MENU.filter(m => m[0] !== 'config' || dir()), atual = t === 'r' ? 'lista' : T[t] ? t : 'inicio';
  const abertos = mudou ? null : [...document.querySelectorAll('main details')].map(d => d.open);
  const link = (m, curto) => `<a href="#${m[0]}" ${m[0] === atual ? 'aria-current="page"' : ''}>${curto && m[2] || m[1]}${m[0] === 'pendencias' && n ? `<span class="n">${n}</span>` : ''}</a>`;
  app.innerHTML = `<div class="casca">${demo ? '<div class="demo">DEMONSTRAÇÃO: dados fictícios, nada é salvo. Não digite dados de clientes.</div>' : ''}<nav class="lado" aria-label="Menu"><div class="marca">Studio do Sono<small>Gestão de reclamações</small></div>${itens.map(m => link(m)).join('')}<div class="quem">${e(S.eu.nome)}<br><button class="lk" data-a="sair">Sair</button></div></nav>
<main>${S.abertas ? tela(arg) : '<p class="carregando">Carregando…</p>'}<p class="soCel"><button class="lk" data-a="sair">Sair de ${e(S.eu.nome)}</button></p></main><nav class="baixo" aria-label="Menu">${itens.filter(m => !['conferencia'].includes(m[0])).map(m => link(m, true)).join('')}</nav></div>`;
  abertos?.forEach((o, i) => { const d = document.querySelectorAll('main details')[i]; if (d) d.open = o; });
  if (mudou) scrollTo(0, 0);
}
addEventListener('hashchange', () => { if (dlg.open) dlg.close(); pintar(); });
document.addEventListener('focusout', () => setTimeout(() => adiado && !dlg.open && pintar(), 150));
setInterval(() => { if (S.eu && !dlg.open) pintar(); }, 60e3);

function telaEntrar(msg = '') {
  rotaAtual = null;
  app.innerHTML = `<div class="entrada"><div><h1>Nenhuma reclamação esquecida.</h1><p>Studio do Sono · Gestão de reclamações do Reclame Aqui</p></div>${demo
    ? `<div class="caixa"><h2>Demonstração</h2><p>Os dados são fictícios e somem ao fechar. Escolha um perfil para ver o que cada um acessa.</p><div class="acoes"><button class="bt p" data-a="entrarDemo" data-id="dir">Entrar como diretoria</button><button class="bt" data-a="entrarDemo" data-id="ana">Entrar como funcionário</button></div></div>`
    : `<form data-f="entrar"><h2>Entrar</h2>${msg ? `<div class="alerta mal">${e(msg)}</div>` : ''}${campo('email', 'E-mail', '', 'type="email" autocomplete="username" required')}${campo('senha', 'Senha', '', 'type="password" autocomplete="current-password" required')}<div class="acoes"><button class="bt p">Entrar</button><button type="button" class="lk" data-a="esqueci">Criar ou trocar a senha</button></div></form>`}</div>`;
}

// ---------- Ações ----------
const quando = () => campo('quando', 'Publicado em', paraInput(Date.now()), 'type="datetime-local" required');
const ler = v => { const t = deInput(v); if (!t) throw new Aviso('Informe a data e a hora.'); if (t > Date.now() + 6e4) throw new Aviso('A data está no futuro.'); return t; };
const linhas = s => [...new Set(s.split('\n').map(x => x.trim()).filter(Boolean))];
const atual = () => achar(rota()[1]);
// Pega sempre a versão mais nova da ficha na hora de salvar.
const com = fn => async f => { await fn(atual(), f); if (atual()?.encerrada || S.antiga) await atualizarFechadas(); };
async function atualizarFechadas() { S.fechadas = await D.fechadas(); if (S.antiga) S.antiga = await D.porNumero(S.antiga.numero); pintar(); }

const A = {
  fechar: () => dlg.close(),
  sair: () => { location.hash = '#inicio'; banco.sair(); },
  entrarDemo: b => { location.hash = '#inicio'; banco.entrarDemo(b.dataset.id); },
  esqueci: () => janela('Criar ou trocar a senha', campo('email', 'Seu e-mail', $('#c-email')?.value, 'type="email" required'), 'Enviar link', f => banco.enviarRedefinicao(f.email.trim()), 'Se o e-mail estiver cadastrado, o link chega em alguns minutos. Veja também o spam.'),
  abrirEntrada: b => fazer(async () => {
    const n = b.dataset.id; let r = achar(n);
    if (!r && (r = await D.porNumero(n))) S.antiga = r;
    if (r) { location.hash = '#r-' + n; return; }
    S.nova = R.daEntrada(S.entrada.find(x => x.numero === n), S.cfg);
    if (location.hash === '#nova') pintar(true); else location.hash = '#nova';
  }, '', b),
  limparEntrada: b => fazer(() => D.tirarDaEntrada(S.entrada.find(x => x.numero === atual().numero)), 'Conferido.', b),
  registrarEntrada: b => fazer(async () => {
    const num = atual().numero, en = S.entrada.find(x => x.numero === num), n = R.novidades(en, atual(), S.eventos);
    for (const i of n.interacoes) await D.registrarInteracao(await D.porNumero(num), i, S.cfg);
    if (n.avaliacao) return A.avaliacao(null, n.avaliacao, en);
    await D.tirarDaEntrada(en); avisar('Registrado no histórico.');
  }, '', b),
  manual: () => { S.nova = { prioridade: 'normal' }; pintar(true); }, recomecar: () => { S.nova = null; pintar(true); },
  acharAntiga: b => fazer(async () => { const r = await D.porNumero(S.busca.trim()); if (!r) throw new Aviso('Número não encontrado.'); S.antiga = r; location.hash = '#r-' + r.numero; }, '', b),
  resposta: b => janela('Resposta publicada', `${area('texto', 'Texto que foi publicado no Reclame Aqui', b.dataset.usar ? S.ia.texto : '', 'Registre exatamente o que foi ao ar.')}${quando()}`, 'Registrar', com(async (r, f) => { await D.resposta(r, f.texto, ler(f.quando)); S.ia = {}; })),
  replica: () => janela('Réplica recebida', area('texto', 'Texto da réplica') + quando(), 'Registrar', com((r, f) => D.replica(r, f.texto, ler(f.quando), S.cfg))),
  contato: () => janela('Contato interno', area('texto', 'Com quem falou e o que ficou definido'), 'Registrar', com((r, f) => D.nota(r, 'contato', f.texto))),
  moderacao: () => janela('Pedido de moderação', `<p>Peça moderação só com motivo previsto no manual do Reclame Aqui. Os pedidos são analisados na auditoria do RA1000.</p>${area('texto', 'Motivo e resultado, se já houver')}`, 'Registrar', com((r, f) => D.nota(r, 'moderacao', f.texto))),
  documento: () => janela('Documento', campo('nome', 'O que é', '', 'placeholder="Ex.: foto do produto"') + campo('link', 'Link do arquivo no Google Drive', '', 'type="url"') + '<p class="dica">Guarde em pasta restrita da empresa. Não use link aberto para qualquer pessoa.</p>', 'Registrar', com((r, f) => D.documento(r, f.nome, f.link.trim()))),
  providencia: () => tarefa('providencia', 'Providência', 'O que precisa ser feito e por quem'),
  compromisso: () => tarefa('compromisso', 'Compromisso assumido', 'O que foi prometido ao consumidor'),
  concluir: b => fazer(() => D.concluirTarefa(atual(), b.dataset.id), 'Concluído.', b),
  solucao: () => janela('Solução informada pela empresa', area('texto', 'O que foi feito e como foi confirmado', '', 'Isto registra a visão da empresa. A solução só é reconhecida quando o consumidor avaliar.'), 'Registrar', com((r, f) => D.solucao(r, f.texto))),
  pedido: () => janela('Pedido de avaliação', '<p>Use o botão de solicitar avaliação na área da empresa no Reclame Aqui e confirme aqui. Peça avaliação sincera, sem sugerir nota nem oferecer vantagem.</p>', 'Já solicitei', com(r => D.pedirAvaliacao(r))),
  avaliacao: (b, v, en) => { janela('Avaliação do consumidor', `<div class="g2">${campo('nota', 'Nota (0 a 10)', '', 'type="number" min="0" max="10" step="1" required')}${campo('quando', 'Data da avaliação', paraInput(Date.now()), 'type="datetime-local" required')}</div>${simNao('resolvido', 'O problema foi resolvido?')}${simNao('voltaria', 'Voltaria a fazer negócio?')}${area('comentario', 'Comentário final')}${area('motivo', 'Motivo da avaliação negativa', '', 'Uso interno. Obrigatório se a nota for menor que 7 ou se não foi resolvido.')}`, 'Registrar',
    com(async (r, f) => { await D.avaliacao(r, { nota: Number(f.nota), resolvido: f.resolvido ? f.resolvido === 's' : null, voltaria: f.voltaria ? f.voltaria === 's' : null, comentario: f.comentario, motivo: f.motivo, data: ler(f.quando) }); if (en) await D.tirarDaEntrada(en); }));
    if (v) { const F = $('form', dlg).elements; F.nota.value = v.nota; F.quando.value = paraInput(v.data); F.resolvido.value = v.resolvido ? 's' : 'n'; F.voltaria.value = v.voltaria ? 's' : 'n'; F.comentario.value = v.comentario; }
  },
  encerrar: () => janela('Encerrar atendimento', `${atual().avaliacao ? '' : '<div class="alerta">O consumidor ainda não avaliou. No Reclame Aqui a reclamação continua aberta.</div>'}${area('texto', 'Motivo ou observação')}`, 'Encerrar', async f => { await D.encerrar(atual(), f.texto); await atualizarFechadas(); }),
  reabrir: () => janela('Reabrir atendimento', `${area('texto', 'Motivo')}<p class="dica">Os prazos originais continuam valendo.</p>`, 'Reabrir', com((r, f) => D.reabrir(r, f.texto))),
  arquivar: () => janela('Arquivar', `<p>Retira a reclamação das listas e indicadores. O histórico é mantido. Use só para cadastro errado.</p>${area('texto', 'Motivo')}`, 'Arquivar', async f => { await D.arquivar(atual(), f.texto); await atualizarFechadas(); location.hash = '#lista'; }),
  responsavel: () => { const r = atual(); janela('Definir responsável', escolha('uid', 'Responsável', ativos().map(u => [u.id, u.nome]), r.responsavelUid || S.eu.uid, null) + (r.responsavelUid ? area('motivo', 'Motivo da troca') : ''), 'Salvar', com((r, f) => { const u = S.usuarios.find(x => x.id === f.uid); return D.responsavel(r, { uid: u.id, nome: u.nome }, f.motivo); })); },
  prazo: () => { const r = atual(); janela('Mudar prazo', escolha('campo', 'Qual prazo', [['prazoResolucao', 'Resolução'], ...(r.respondidaEm ? [] : [['prazoResposta', 'Primeira resposta']])], 'prazoResolucao', null) + campo('valor', 'Nova data', '', 'type="datetime-local" required') + area('motivo', 'Justificativa'), 'Salvar', com((r, f) => D.mudarPrazo(r, f.campo, deInput(f.valor), f.motivo))); },
  editar: () => { const r = atual(), c = S.cfg; janela('Corrigir dados', `<div class="g2">${campo('consumidor', 'Consumidor', r.consumidor)}${campo('pedido', 'Pedido', r.pedido)}${campo('link', 'Link original', r.link, 'type="url"')}${escolha('loja', 'Loja', c.lojas, r.loja, 'Não identificada')}${escolha('produto', 'Produto', c.produtos, r.produto)}${escolha('fornecedor', 'Fornecedor', c.fornecedores, r.fornecedor)}${escolha('categoria', 'Motivo principal', c.categorias, r.categoria)}${escolha('categoria2', 'Motivo secundário', c.categorias, r.categoria2, 'Nenhum')}${escolha('setor', 'Setor', c.setores, r.setor)}${escolha('prioridade', 'Prioridade', Object.entries(R.PRIORIDADES), r.prioridade, null)}</div>${area('obs', 'Observações internas', r.obs)}`, 'Salvar', com((r, f) => D.editar(r, f))); },

  async copiar(b) {
    const c = R.conferirResposta(S.ia.texto, atual());
    if (c.graves.length) return avisar(c.graves[0], true);
    fazer(() => navigator.clipboard.writeText(S.ia.texto), 'Copiada. Publique no Reclame Aqui e depois registre.', b);
  },
  ia(b) {
    const k = b.dataset.k, r = atual();
    if (k === 'melhorar' && !S.ia.texto?.trim()) return avisar('Escreva ou escolha um texto para melhorar.', true);
    const texto = montarTexto(k, r, S.eventos || [], S.ia.fatos || '', S.ia.texto || '');
    dlg.innerHTML = `<form><h2>Confira o que será enviado à IA</h2><p>O Google pode ler e usar este texto. Apague qualquer nome, endereço, telefone ou documento que tenha sobrado.</p>${area('texto', 'Texto', texto, '', 'style="min-height:300px"')}<div class="campo"><label style="font-weight:400"><input type="checkbox" name="ok" required>Conferi: não há dados pessoais</label></div><div class="acoes"><button type="button" class="bt" data-a="fechar">Cancelar</button><button class="bt p">Enviar</button></div></form>`;
    $('form', dlg).onsubmit = async ev => {
      ev.preventDefault(); const t = ev.target.texto.value;
      for (const [n, re] of R.PADROES) if (t.match(re)) return avisar(`Ainda há ${n} no texto. Retire antes de enviar.`, true);
      dlg.close(); const x = S.ia; x.ocupada = true; pintar(true);
      await fazer(async () => { const s = (await banco.gerar(S.cfg.ia.modelo, INSTRUCAO, t)).trim(); if (!s) throw new Aviso('A IA não devolveu texto. Use um modelo de resposta.'); if (ACOES[k][2]) x.texto = s; else { x.analise = s; x.titulo = ACOES[k][0]; } }, 'Pronto. Revise antes de usar.');
      x.ocupada = false; pintar(true);
    };
    dlg.showModal();
  },
  usuario: b => { const u = S.usuarios.find(x => x.id === b.dataset.id), eu = u?.id === S.eu.uid; janela(u ? 'Alterar usuário' : 'Novo usuário', campo('nome', 'Nome', u?.nome, 'required') + campo('email', 'E-mail', u?.email, `type="email" ${u ? 'readonly' : 'required'}`) + (eu ? '<p class="dica">Você não pode mudar o próprio perfil nem se desativar.</p>' : escolha('perfil', 'Perfil', [['funcionario', 'Funcionário do setor'], ['diretoria', 'Diretoria']], u?.perfil || 'funcionario', null) + (u ? `<label style="font-weight:400"><input type="checkbox" name="ativo" ${u.ativo ? 'checked' : ''}>Acesso ativo</label>` : '<p class="dica">A pessoa recebe um e-mail com o link para criar a própria senha.</p>')), 'Salvar', async f => { await D.salvarUsuario({ uid: u?.id, nome: f.nome, email: u?.email || f.email, perfil: eu ? u.perfil : f.perfil, ativo: u ? (eu ? true : f.ativo) : true }, !u); setTimeout(() => pintar(true)); }, u ? 'Usuário atualizado.' : 'Usuário criado e link enviado.'); },
  auditoria: b => fazer(async () => { const l = await D.auditoria(); $('#aud').innerHTML = `<div class="lista" style="margin-top:14px">${l.map(x => `<div class="tarefa"><div><b>${e(x.acao)}</b><p class="meta">${e(x.detalhe)} · ${e(x.autorNome)} · ${R.dataHora(x.em)}</p></div></div>`).join('') || '<p class="vazio">Nenhuma alteração.</p>'}</div>`; }, '', b),
  backup: b => fazer(async () => {
    const u = URL.createObjectURL(new Blob([JSON.stringify(await D.backup(), null, 1)], { type: 'application/json' })), a = document.createElement('a');
    a.href = u; a.download = `reclamacoes-copia-${R.isoDia(new Date())}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1e4);
    await D.salvarConfig({ ...S.cfg, ultimoBackup: Date.now() }, 'Cópia de segurança baixada'); setTimeout(() => pintar(true));
  }, 'Cópia baixada.', b)
};
function tarefa(tipo, titulo, rot) { janela(titulo, area('texto', rot) + campo('prazo', 'Prazo', '', 'type="datetime-local" required'), 'Registrar', com((r, f) => D.novaTarefa(r, tipo, f.texto, deInput(f.prazo)))); }

const salvarCfg = (mud, oque, bt) => fazer(async () => { const c = { ...S.cfg, ...mud }; await D.salvarConfig(c, oque); S.cfg = c; setTimeout(() => pintar(true)); }, 'Configuração salva.', bt);
const FORM = {
  entrar: (f, b) => fazer(() => banco.entrar(f.email.trim(), f.senha), '', b),
  ler: f => { if (!f.bruto.trim()) return avisar('Cole o texto da reclamação.', true); S.nova = R.lerReclamacao(f.bruto, S.cfg); pintar(true); },
  criar: (f, b) => fazer(async () => {
    const u = S.usuarios.find(x => x.id === f.responsavelUid);
    const r = await D.criarReclamacao({ ...f, numero: f.numero.replace(/\D/g, ''), publicadaEm: deInput(f.publicadaEm), responsavelNome: u?.nome || '' }, S.cfg);
    const en = S.entrada.find(x => x.numero === r.numero);
    if (en && !en.interacoes.length && !en.avaliacao) await D.tirarDaEntrada(en);
    S.nova = null; location.hash = '#r-' + r.numero;
  }, 'Reclamação cadastrada.', b),
  conferir: async (f, b) => { if (await fazer(() => D.conferencia({ novas: +f.novas, interacoes: +f.interacoes, avaliacoes: +f.avaliacoes, reputacao: f.reputacao, pendencias: f.pendencias }), 'Conferência registrada.', b)) pintar(true); },
  cadastros: (f, b) => salvarCfg({ lojas: linhas(f.lojas), setores: linhas(f.setores), produtos: linhas(f.produtos), fornecedores: linhas(f.fornecedores), categorias: linhas(f.categorias) }, 'Cadastros', b),
  prazos: (f, b) => {
    const dias = [0, 1, 2, 3, 4, 5, 6].filter(i => f['d' + i]), fer = linhas(f.feriados).map(x => x.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)), conf = linhas(f.conferencias);
    if (!dias.length) return avisar('Marque ao menos um dia de trabalho.', true);
    if (f.fim <= f.inicio) return avisar('O fechamento precisa ser depois da abertura.', true);
    if (fer.some(x => !x)) return avisar('Escreva os feriados como 23/04/2027.', true);
    if (conf.some(x => !/^([01]\d|2[0-3]):[0-5]\d$/.test(x))) return avisar('Escreva os horários como 09:30.', true);
    salvarCfg({ prazos: { resposta: +f.resposta, replica: +f.replica, resolucao: +f.resolucao, aviso: +f.aviso, ajustar: f.ajustar, tolerancia: +f.tolerancia }, expediente: { dias, inicio: f.inicio, fim: f.fim }, feriados: fer.map(x => `${x[3]}-${x[2]}-${x[1]}`), conferencias: conf.sort(), sessaoMinutos: +f.sessaoMinutos }, 'Prazos e expediente', b);
  },
  modelos: (f, b) => salvarCfg({ modelos: [...S.cfg.modelos.map((_, i) => ({ nome: f['n' + i].trim(), texto: f['t' + i] })), { nome: f.nx.trim(), texto: f.tx }].filter(m => m.nome), ia: { ativa: !!f.ia, modelo: f.modelo.trim() } }, 'Modelos e IA', b)
};
document.addEventListener('click', ev => { const b = ev.target.closest('[data-a]'); if (b && !b.disabled) { ev.preventDefault(); A[b.dataset.a]?.(b); } });
document.addEventListener('submit', ev => { ev.preventDefault(); const k = ev.target.dataset.f; if (k) FORM[k](lerForm(ev.target), ev.submitter); });
document.addEventListener('input', ev => {
  const x = ev.target;
  if (x.dataset.ia) { S.ia[x.dataset.ia] = x.value; if (x.dataset.ia === 'texto') $('#checa').innerHTML = checagem(atual()); }
  if (['busca', 'fLoja', 'fResp', 'fPrio'].includes(x.id)) { S[x.id] = x.value; const d = $('#res'); d.innerHTML = resultado(d.dataset.f); }
  if (x.id === 'ia-modelo' && x.value) { S.ia.texto = S.cfg.modelos[x.value].texto; $('#ia-texto').value = S.ia.texto; $('#checa').innerHTML = checagem(atual()); x.value = ''; }
});

// ---------- Início ----------
const erroLeitura = x => { if (S.eu) { console.error(x); avisar(traduz(x), true); } };
function limparTudo() { paradas.forEach(f => f()); S.pararEv?.(); paradas = []; Object.assign(S, { eu: null, abertas: null, fechadas: null, confs: null, usuarios: [], eventos: null, evNum: null, pararEv: null, ia: {}, nova: null, leitura: null, entrada: [], antiga: null, busca: '', fLoja: '', fResp: '', fPrio: '' }); if (dlg.open) dlg.close(); }
const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento: segue sem lembrar */ } };
const lembrar = k => { try { return localStorage.getItem(k); } catch { return null; } };
let ultimoUso = Date.now(), gravado = 0;
for (const x of ['pointerdown', 'keydown']) addEventListener(x, () => { ultimoUso = Date.now(); if (ultimoUso - gravado > 3e4) { gravado = ultimoUso; guardar('reclamacoes-uso', ultimoUso); } }, true);
const expirou = () => Date.now() - Math.max(ultimoUso, +lembrar('reclamacoes-uso') || 0) > S.cfg.sessaoMinutos * 60e3;
setInterval(() => { if (S.eu && !demo && expirou()) banco.sair().then(() => avisar('Sessão encerrada por falta de uso.')); }, 3e4);

async function entrou(u) {
  limparTudo();
  if (!u) return telaEntrar();
  app.innerHTML = '<p class="carregando">Entrando…</p>';
  try {
    const usoAnterior = +lembrar('reclamacoes-uso') || 0;
    const eu = await banco.ler('usuarios/' + u.uid);
    if (!eu?.ativo || eu.perfil === 'robo') { await banco.sair(); return telaEntrar(eu ? 'Este acesso foi desativado.' : 'Login sem perfil cadastrado. Peça à diretoria para liberar.'); }
    S.cfg = R.comPadrao(await banco.ler('config/geral'));
    if (!demo && performance.now() < 15e3 && usoAnterior && Date.now() - usoAnterior > S.cfg.sessaoMinutos * 60e3 && ultimoUso < Date.now() - performance.now() + 500) { await banco.sair(); return telaEntrar('Sessão encerrada por falta de uso. Entre de novo.'); }
    S.eu = { ...eu, uid: u.uid }; D.definirUsuario(S.eu); guardar('reclamacoes-uso', Date.now());
    paradas = [
      D.ouvirAbertas(l => { S.abertas = l; pintar(); }, erroLeitura), D.ouvirConfig(c => { S.cfg = c; pintar(); }, erroLeitura),
      D.ouvirConferencias(l => { S.confs = l; pintar(); }, erroLeitura), D.ouvirUsuarios(l => { S.usuarios = l; const m = l.find(x => x.id === S.eu?.uid); if (m && !m.ativo) banco.sair(); pintar(); }, erroLeitura)];
    let pararEntrada;
    paradas.push(D.ouvirIntegracao(st => {
      S.leitura = st;
      if (st?.ativa && !pararEntrada) paradas.push(pararEntrada = D.ouvirEntrada(l => { S.entrada = l; pintar(); }, erroLeitura));
      pintar();
    }, erroLeitura));
    S.fechadas = await D.fechadas(); pintar();
  } catch (x) { console.error(x); limparTudo(); telaEntrar(traduz(x)); }
}
(async () => {
  try {
    if (demo) { const m = await import('./banco-demo.js'); banco = m.criarBancoDemo(); await m.semear(banco); }
    else banco = (await import('./banco-firebase.js')).banco;
    D = criarDados(banco); banco.aoMudarLogin(entrou);
  } catch (x) { console.error(x); app.innerHTML = `<p class="carregando">O aplicativo não abriu. Confira os valores do arquivo config.js. <br>${e(x.message)}</p>`; }
  if (!demo && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
})();

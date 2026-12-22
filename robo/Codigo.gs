/**
 * LEITURA AUTOMÁTICA DO RECLAME AQUI — só funciona com a RA API contratada.
 * Roda no Google Apps Script. Lê as reclamações pela API oficial, coloca na
 * caixa de entrada do aplicativo e avisa por e-mail. NÃO publica nada.
 *
 * Nenhuma senha fica neste arquivo. Preencha em:
 * Configurações do projeto > Propriedades do script
 *   RA_USUARIO, RA_SENHA        credenciais que o Reclame Aqui entrega no contrato
 *   FB_PROJETO, FB_CHAVE        projectId e apiKey do Firebase (os do config.js)
 *   ROBO_EMAIL, ROBO_SENHA      login exclusivo do robô no Firebase
 *   AVISAR                      e-mails que recebem o aviso, separados por vírgula
 *   ENDERECO_APP                endereço do aplicativo
 *   DIAS_INICIAIS               quantos dias buscar na primeira vez (padrão 30)
 */
var RA = 'https://app.hugme.com.br/api';
var POR_PAGINA = 50;
var MAX_CHAMADAS = 8; // o limite da API é de 10 por minuto

function ligar() {
  ['RA_USUARIO', 'RA_SENHA', 'FB_PROJETO', 'FB_CHAVE', 'ROBO_EMAIL', 'ROBO_SENHA'].forEach(function (k) { if (!prop(k)) throw new Error('Falta preencher a propriedade ' + k); });
  desligarGatilhos();
  sincronizar();
  if (prop('ERRO')) throw new Error('Não ligou. ' + prop('ERRO'));
  ScriptApp.newTrigger('sincronizar').timeBased().everyMinutes(15).create();
}
function desligar() { desligarGatilhos(); gravarStatus({ ativa: false }); }
function desligarGatilhos() { ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); }); }

function sincronizar() {
  var trava = LockService.getScriptLock();
  if (!trava.tryLock(1000)) return;
  try {
    var agora = Date.now(), chamadas = 1, token = tokenRA();
    var anterior = Number(prop('ULTIMA') || 0);
    var desde = Number(prop('DESDE') || 0) || (anterior ? anterior - 30 * 60000 : agora - Number(prop('DIAS_INICIAIS') || 30) * 86400000);
    var inicio = Number(prop('INICIO') || 0) || agora, pagina = Number(prop('PAGINA') || 1), novas = 0, mudancas = 0, fim = false;
    while (!fim && chamadas < MAX_CHAMADAS - 2) {
      var r = pedirRA('/ticket/v1/tickets?' + consulta({ 'last_modification_date[gte]': new Date(desde).toISOString(), 'page[size]': POR_PAGINA, 'page[number]': pagina, 'sort[creation_date]': 'asc' }), token);
      chamadas++;
      var lista = r.data || [];
      if (lista.length) {
        var docs = lista.map(converter).filter(Boolean);
        var vistos = JSON.parse(prop('VISTOS') || '{}');
        // A leitura recua 30 minutos por segurança; aqui se descarta o que já foi enviado sem mudança.
        docs = docs.filter(function (d) { return vistos[d.numero] !== d.atualizadaEm; });
        if (docs.length) gravarEntrada(docs);
        docs.forEach(function (d) { if (d.publicadaEm > (anterior || agora - 86400000)) novas++; else mudancas++; vistos[d.numero] = d.atualizadaEm; });
        Object.keys(vistos).forEach(function (k) { if (vistos[k] < agora - 2 * 86400000) delete vistos[k]; });
        guardar('VISTOS', JSON.stringify(vistos));
      }
      fim = lista.length < POR_PAGINA; pagina++;
    }
    if (fim) { guardar('ULTIMA', inicio); ['DESDE', 'PAGINA', 'INICIO'].forEach(apagar); }
    else { guardar('DESDE', desde); guardar('PAGINA', pagina); guardar('INICIO', inicio); } // continua na próxima vez
    var st = { ativa: true, erro: '', ultimaOk: fim ? inicio : anterior };
    if (agora - Number(prop('REP') || 0) > 86400000) { try { st.reputacao = lerReputacao(token); guardar('REP', agora); } catch (x) { console.warn('Reputação: ' + x.message); } }
    gravarStatus(st);
    apagar('ERRO'); apagar('FALHAS');
    if (novas || mudancas) avisar('Reclame Aqui: ' + (novas ? novas + (novas === 1 ? ' reclamação nova' : ' reclamações novas') : '') + (novas && mudancas ? ' e ' : '') + (mudancas ? mudancas + (mudancas === 1 ? ' atualização' : ' atualizações') : ''), 'Abra a caixa de entrada do aplicativo para conferir.');
  } catch (x) {
    var n = Number(prop('FALHAS') || 0) + 1, m = String(x.message || x).slice(0, 300);
    guardar('FALHAS', n); guardar('ERRO', m); console.error(m);
    try { gravarStatus({ ativa: true, erro: m }); } catch (y) { console.error(y.message); }
    if (n === 4) avisar('A leitura do Reclame Aqui parou', 'Está falhando há cerca de uma hora. Confiram o site manualmente.\n\nErro: ' + m);
  } finally { trava.releaseLock(); }
}

// ---------- Reclame Aqui ----------
function tokenRA() {
  var r = UrlFetchApp.fetch(RA + '/auth/oauth/token?grant_type=client_credentials', { method: 'post', muteHttpExceptions: true, headers: { Authorization: 'Basic ' + Utilities.base64Encode(prop('RA_USUARIO') + ':' + prop('RA_SENHA')) } });
  if (r.getResponseCode() !== 200) throw new Error('O Reclame Aqui recusou o acesso (código ' + r.getResponseCode() + '). Confira as credenciais e o contrato.');
  return JSON.parse(r.getContentText()).access_token;
}
function pedirRA(caminho, token) {
  var r = UrlFetchApp.fetch(RA + caminho, { muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' } });
  if (r.getResponseCode() !== 200) throw new Error('A API do Reclame Aqui respondeu com o código ' + r.getResponseCode() + '.');
  return JSON.parse(r.getContentText());
}
function lerReputacao(token) {
  var e = pedirRA('/companies/v1/companies/organization', token)[0];
  if (!e) return [];
  return pedirRA('/companies/v1/companies/' + e.companyId + '/reputation', token)
    .filter(function (p) { return ['SEISMESES', 'DOZEMESES'].indexOf(p.period && p.period.periodKey) >= 0; })
    .map(function (p) { return { periodo: p.period.periodKey, nome: String((p.reputation || {}).name || ''), nota: num(p.finalGrade), respostas: num(p.responseIndex), solucao: num(p.solutionsPercentage), voltaria: num(p.wouldDoBusinessAgainPercentage), media: num(p.avgGrade), avaliacoes: num(p.assessedComplaints) }; });
}
/** Guarda só o necessário: CPF, RG, telefone, e-mail, nascimento e mensagens privadas são descartados. */
function converter(t) {
  var numero = String(t.source_external_id || '').replace(/\D/g, '');
  if (!t.ra_status || !/^\d{5,12}$/.test(numero)) return null; // não é reclamação do Reclame Aqui
  var texto = limpar(t.complaint_content), inter = [];
  (t.interactions || []).forEach(function (i) {
    var tipo = Number(i.ticket_interaction_type_id), msg = limpar(i.message);
    if (i.privacy === true || !msg) return;
    if (tipo === 2) inter.push({ tipo: 'resposta', texto: msg, quando: ms(i.creation_date) });
    if (tipo === 1 && msg !== texto) inter.push({ tipo: 'replica', texto: msg, quando: ms(i.creation_date) });
  });
  if (t.complaint_response_content && !inter.some(function (i) { return i.tipo === 'resposta'; })) inter.push({ tipo: 'resposta', texto: limpar(t.complaint_response_content), quando: ms(t.complaint_response_date) });
  inter.sort(function (a, b) { return a.quando - b.quando; });
  var temNota = t.rating !== null && t.rating !== undefined && t.rating !== '' && [9, 18, 19].indexOf(Number(t.ra_status.id)) >= 0;
  return {
    numero: numero, titulo: limpar(t.complaint_title).slice(0, 300), texto: texto, publicadaEm: ms(t.creation_date), consumidor: String((t.customer || {}).name || ''),
    motivo: String(t.ra_reason || ''), situacao: String(t.ra_status.name || ''), interacoes: inter.slice(-60),
    avaliacao: temNota ? { nota: num(t.rating), resolvido: t.resolved_issue === true, voltaria: t.back_doing_business === true, comentario: limpar(t.consumer_consideration), data: ms(t.consumer_consideration_date) || ms(t.last_modification_date) } : null,
    atualizadaEm: ms(t.last_modification_date) || Date.now()
  };
}
function limpar(s) { return String(s || '').replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim().slice(0, 20000); }
function ms(d) { var t = d ? new Date(d).getTime() : 0; return isNaN(t) ? 0 : t; }
function num(v) { var n = Number(String(v === null || v === undefined ? '' : v).replace(',', '.')); return isNaN(n) ? 0 : n; }
function consulta(o) { return Object.keys(o).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(o[k]); }).join('&'); }

// ---------- Firebase (com o login do robô, que só escreve na caixa de entrada) ----------
function tokenFB() {
  var c = CacheService.getScriptCache(), t = c.get('fb');
  if (t) return t;
  var r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + encodeURIComponent(prop('FB_CHAVE')), { method: 'post', contentType: 'application/json', muteHttpExceptions: true, payload: JSON.stringify({ email: prop('ROBO_EMAIL'), password: prop('ROBO_SENHA'), returnSecureToken: true }) });
  if (r.getResponseCode() !== 200) throw new Error('O Firebase recusou o login do robô.');
  t = JSON.parse(r.getContentText()).idToken; c.put('fb', t, 3000);
  return t;
}
function gravarFB(escritas) {
  var base = 'projects/' + prop('FB_PROJETO') + '/databases/(default)/documents';
  var r = UrlFetchApp.fetch('https://firestore.googleapis.com/v1/' + base + ':commit', { method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + tokenFB() },
    payload: JSON.stringify({ writes: escritas.map(function (e) { var w = { update: { name: base + '/' + e.path, fields: valor(e.data).mapValue.fields } }; if (e.parcial) w.updateMask = { fieldPaths: Object.keys(e.data) }; return w; }) }) });
  if (r.getResponseCode() !== 200) throw new Error('O banco de dados recusou a gravação (código ' + r.getResponseCode() + ').');
}
function gravarEntrada(docs) { for (var i = 0; i < docs.length; i += 10) gravarFB(docs.slice(i, i + 10).map(function (d) { return { path: 'entrada/' + d.numero, data: d }; })); }
function gravarStatus(s) { s.em = Date.now(); gravarFB([{ path: 'integracao/status', data: s, parcial: true }]); }
function valor(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return v % 1 === 0 ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(valor) } };
  if (typeof v === 'object') { var f = {}; Object.keys(v).forEach(function (k) { f[k] = valor(v[k]); }); return { mapValue: { fields: f } }; }
  return { stringValue: String(v) };
}

// ---------- Apoio ----------
function avisar(assunto, texto) { var p = prop('AVISAR'); if (p) MailApp.sendEmail(p, assunto, texto + (prop('ENDERECO_APP') ? '\n\n' + prop('ENDERECO_APP') : '') + '\n\nPor segurança, este aviso não traz dados de clientes.'); }
function prop(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function guardar(k, v) { PropertiesService.getScriptProperties().setProperty(k, String(v)); }
function apagar(k) { PropertiesService.getScriptProperties().deleteProperty(k); }

// ==UserScript==
// @name         SinergyRH - Saldo de Horas, Sugestão e Conferência Rhescala (v10.1)
// @namespace    http://tampermonkey.net/
// @version      10.1
// @description  Mostra saldo de extras (+) ou débitos (-), alertas de escala e agora importa o JSON de folha (16 a 15) exportado pelo Rhescala para cruzar automaticamente (por matrícula ou nome) folgas, férias, atestados, cursos e horários previstos dia a dia, além de priorizar a escala do Rhescala na sugestão do modal de troca de horário.
// @author       Maycon / Muse
// @match        https://www.pontosinergyrh.com.br/Tratamento*
// @run-at       document-end
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    // =========================================================================
    // CONFIG — tudo que era número mágico espalhado, agora num só lugar
    // =========================================================================
    const CONFIG = {
        metas: { padrao: 440, domingo: 420, feriado: 345 }, // até 13/12/2026: 7h20, 7h, 5h45
        // Virada 5x2: de 14/12/2026 em diante, 8h24 de trabalho + 1h de almoço.
        // Seg–Sáb abertura 10h00–19h24, fechamento 12h36–22h00.
        // Domingo 11h50–21h14 (também 8h24 + 1h).
        corte5x2: '14/12/2026',
        metas5x2: { padrao: 504, domingo: 504, feriado: 345 },
        toleranciaMinutos: 5,
        toleranciaTurnoEntrada: 35,
        toleranciaTurnoSaida: 20,
        // 1274 = código interno que aparecia como escala de folga no sistema.
        // Se esse código mudar, ajuste só aqui.
        codigosFolga: ['AFA', 'DSR', 'FOLGA', '1274'],
        favoritos: [
            { inicio: '10:00', fim: '19:24', etiqueta: '⭐ 5x2 Abertura 10:00 às 19:24 (8h24)' },
            { inicio: '12:36', fim: '22:00', etiqueta: '⭐ 5x2 Fechamento 12:36 às 22:00 (8h24)' },
            { inicio: '11:50', fim: '21:14', etiqueta: '☀️ DOM 5x2 11:50 às 21:14 (8h24)' },
            { inicio: '10:00', fim: '18:20', etiqueta: '⭐ 10:00 às 18:20 (7h20)' },
            { inicio: '12:00', fim: '20:20', etiqueta: '⭐ 12:00 às 20:20 (7h20)' },
            { inicio: '13:40', fim: '22:00', etiqueta: '⭐ 13:40 às 22:00 (7h20)' },
            { inicio: '12:00', fim: '20:00', etiqueta: '☀️ DOM 12:00 às 20:00 (7h)' },
            { inicio: '13:00', fim: '21:00', etiqueta: '☀️ DOM 13:00 às 21:00 (7h)' },
            { inicio: '10:00', fim: '16:15', etiqueta: '🎓 APRENDIZ 10:00 às 16:15' }
        ]
    };

    const STORAGE_KEY_RHESCALA = 'sinergy_rhescala_ponto_v1';
    const STORAGE_KEY_VINCULOS = 'sinergy_rhescala_vinculos_v1';
    const TIPOS_AUSENCIA_RHESCALA = new Set(['F', 'FF', 'DO', 'FE', 'AT', 'C', 'LF']);

    const DEBUG = false;
    function log(...args) { if (DEBUG) console.log('[SinergyRH v10.1]', ...args); }

    const mapaRegistrosPorData = {};
    let analisandoTabela = false;

    // =========================================================================
    // Persistência & Matching Rhescala (v10)
    // =========================================================================
    function carregarDadosRhescala() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY_RHESCALA);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (!parsed || parsed.system !== 'rhescala-ponto' || !Array.isArray(parsed.colaboradores)) {
                return null;
            }
            return parsed;
        } catch (e) {
            log('Erro ao ler JSON Rhescala do localStorage:', e);
            return null;
        }
    }

    function salvarDadosRhescala(payload) {
        localStorage.setItem(STORAGE_KEY_RHESCALA, JSON.stringify(payload));
    }

    function limparDadosRhescala() {
        localStorage.removeItem(STORAGE_KEY_RHESCALA);
    }

    function carregarVinculosManuais() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY_VINCULOS);
            return raw ? JSON.parse(raw) : {};
        } catch {
            return {};
        }
    }

    function salvarVinculoManual(chaveTela, empId) {
        const vinculos = carregarVinculosManuais();
        if (!empId) delete vinculos[chaveTela];
        else vinculos[chaveTela] = empId;
        localStorage.setItem(STORAGE_KEY_VINCULOS, JSON.stringify(vinculos));
    }

    function normalizarTexto(str) {
        return String(str || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^A-Z0-9\s]/gi, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .toUpperCase();
    }

    function normalizarMatricula(mat) {
        const digits = String(mat || '').replace(/\D/g, '');
        if (!digits) return '';
        return digits.replace(/^0+/, '') || '0';
    }

    /**
     * Detecta matrícula e nome do colaborador atualmente aberto na tela de Tratamento do SinergyRH.
     * Padrão típico exibido na página: "110883 - ERIKA MONIQUE FONSECA DA - 10/11/2016".
     */
    function identificarColaboradorNaTela() {
        const regexComAdmissao = /\b(\d{3,10})\s*-\s*([A-ZÀ-Ú][A-ZÀ-Ú\s.'-]+?)\s*-\s*\d{2}\/\d{2}\/\d{4}/i;
        const regexSemAdmissao = /^\s*(\d{3,10})\s*-\s*([A-ZÀ-Ú][A-ZÀ-Ú\s.'-]{2,})\s*$/i;

        // 1) Procura primeiro em elementos de cabeçalho/painel (usa textContent para evitar reflow)
        const candidatosTexto = document.querySelectorAll('h1, h2, h3, h4, h5, span, strong, b, label, p, div.panel-heading, div.ibox-title');
        for (const el of candidatosTexto) {
            if (el.closest('#tblEmpresaBody') || el.closest('#sinergy-resumo')) continue;
            const txt = (el.textContent || '').trim();
            if (!txt || txt.length > 220) continue;
            const m = txt.match(regexComAdmissao);
            if (m) {
                return {
                    matricula: m[1].trim(),
                    nome: m[2].trim(),
                    chave: `mat:${normalizarMatricula(m[1])}`
                };
            }
        }

        // 2) Fallback: inputs de busca/seleção de funcionário na tela
        const inputs = document.querySelectorAll('input[type="text"], input:not([type])');
        for (const inp of inputs) {
            const val = (inp.value || '').trim();
            const m = val.match(regexComAdmissao) || val.match(regexSemAdmissao);
            if (m) {
                return {
                    matricula: m[1].trim(),
                    nome: m[2].trim(),
                    chave: `mat:${normalizarMatricula(m[1])}`
                };
            }
        }

        return null;
    }

    function encontrarColaboradorRhescala(colabTela, dadosRhescala) {
        if (!colabTela || !dadosRhescala || !Array.isArray(dadosRhescala.colaboradores)) {
            return { colaborador: null, metodo: null };
        }
        const lista = dadosRhescala.colaboradores;
        const matTelaNorm = normalizarMatricula(colabTela.matricula);
        const nomeTelaNorm = normalizarTexto(colabTela.nome);

        // 1) Vínculo manual salvo pelo usuário
        const vinculos = carregarVinculosManuais();
        const idManual = vinculos[colabTela.chave] || (nomeTelaNorm ? vinculos[`nome:${nomeTelaNorm}`] : null);
        if (idManual) {
            const found = lista.find(c => c.id === idManual);
            if (found) return { colaborador: found, metodo: 'manual' };
        }

        // 2) Casamento exato por matrícula
        if (matTelaNorm) {
            const foundMat = lista.find(c => normalizarMatricula(c.matricula) === matTelaNorm);
            if (foundMat) return { colaborador: foundMat, metodo: 'matricula' };
        }

        // 3) Fallback por nome normalizado (exato ou prefixo, pois o SinergyRH pode truncar nomes longos)
        if (nomeTelaNorm) {
            const foundExact = lista.find(c => normalizarTexto(c.nome) === nomeTelaNorm);
            if (foundExact) return { colaborador: foundExact, metodo: 'nome' };

            const foundPrefix = lista.find(c => {
                const n = normalizarTexto(c.nome);
                if (!n || n.length < 5) return false;
                return nomeTelaNorm.startsWith(n) || n.startsWith(nomeTelaNorm);
            });
            if (foundPrefix) return { colaborador: foundPrefix, metodo: 'nome' };
        }

        return { colaborador: null, metodo: null };
    }

    // =========================================================================
    // Utilidades de tempo
    // =========================================================================
    function paraMinutos(horaStr) {
        if (!horaStr) return null;
        const partes = String(horaStr).trim().split(':');
        if (partes.length < 2) return null;
        const h = parseInt(partes[0], 10);
        const m = parseInt(partes[1], 10);
        if (isNaN(h) || isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
        return (h * 60) + m;
    }

    function paraHoraStr(minutosTotais) {
        if (minutosTotais === null || minutosTotais === undefined || isNaN(minutosTotais)) return '--:--';
        const sinal = minutosTotais < 0 ? '-' : '+';
        const mins = Math.abs(minutosTotais);
        const h = Math.floor(mins / 60).toString().padStart(2, '0');
        const m = (mins % 60).toString().padStart(2, '0');
        return `${sinal}${h}:${m}`;
    }

    function diffMinutos(fimMin, inicioMin) {
        if (fimMin === null || inicioMin === null) return null;
        let d = fimMin - inicioMin;
        if (d < 0) d += 1440; // virada de meia-noite
        return d;
    }

    function parseHorarios(texto) {
        if (!texto) return null;
        const strs = texto.match(/\d{2}:\d{2}/g) || [];
        if (strs.length < 2) return null;
        const mins = strs.map(paraMinutos);
        if (mins.some(v => v === null)) return null;
        let fimMin = mins[mins.length - 1];
        if (fimMin < mins[0]) fimMin += 1440;
        const jornadaMin = calcularJornadaEscalaMinutos(strs);
        return {
            strs,
            mins,
            inicioMin: mins[0],
            fimMin,
            almocoSaidaMin: mins.length >= 4 ? mins[1] : null,
            jornadaMin
        };
    }

    function calcularJornadaEscalaMinutos(horariosArray) {
        if (!horariosArray || horariosArray.length < 2) return null;
        const mins = horariosArray.map(paraMinutos);
        if (mins.some(v => v === null)) return null;
        if (mins.length >= 4) {
            const p1 = diffMinutos(mins[1], mins[0]);
            const p2 = diffMinutos(mins[3], mins[2]);
            if (p1 === null || p2 === null) return null;
            return p1 + p2;
        }
        if (mins.length === 2) {
            const totalBruto = diffMinutos(mins[1], mins[0]);
            if (totalBruto === null) return null;
            return totalBruto >= 420 ? totalBruto - 60 : totalBruto;
        }
        return null;
    }

    function isDomingoPorData(dataStr, textoColuna) {
        if (dataStr) {
            const m = dataStr.match(/(\d{2})\/(\d{2})\/(\d{4})/);
            if (m) {
                const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
                if (!isNaN(d.getTime())) return d.getDay() === 0;
            }
        }
        return String(textoColuna || '').toLowerCase().includes('dom');
    }

    function isRegime5x2(dataStr) {
        if (!dataStr) return false;
        const m = String(dataStr).match(/(\d{2})\/(\d{2})\/(\d{4})/);
        if (!m) return false;
        const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
        const c = CONFIG.corte5x2.match(/(\d{2})\/(\d{2})\/(\d{4})/);
        const corte = new Date(Number(c[3]), Number(c[2]) - 1, Number(c[1]));
        return !isNaN(d.getTime()) && d >= corte;
    }

    function metasDaData(dataStr) {
        return isRegime5x2(dataStr) ? CONFIG.metas5x2 : CONFIG.metas;
    }

    function problemsJoinSafely(arr) {
        return arr.join(' | ');
    }

    // =========================================================================
    // Estilos
    // =========================================================================
    function injetarEstilos() {
        ['sinergy-v9-style', 'sinergy-v9-2-style', 'sinergy-v9-3-style', 'sinergy-v9-4-style', 'sinergy-v9-5-style'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.remove();
        });
        if (document.getElementById('sinergy-v10-style')) return;
        const style = document.createElement('style');
        style.id = 'sinergy-v10-style';
        style.textContent = `
            .sinergy-saldo-pos { color: #28a745; font-weight: bold; }
            .sinergy-saldo-neg { color: #dc3545; font-weight: bold; }
            .sinergy-saldo-ok { color: #6c757d; }
            .sinergy-row-erro { background-color: #f8d7da !important; border-left: 5px solid #dc3545; }
            .sinergy-row-atencao { background-color: #fff3cd !important; border-left: 5px solid #ffc107; }
            .sinergy-row-aviso { background-color: #ffe5d0 !important; border-left: 5px solid #fd7e14; }
            .alerta-sinergy-badge { font-size: 10px; font-weight: bold; color: #721c24; background-color: rgba(255,255,255,0.92); border: 1px solid #dc3545; border-radius: 4px; padding: 3px 5px; margin-top: 4px; line-height: 1.25; }
            .rhescala-badge-ok { font-size: 10px; font-weight: 600; color: #0f5132; background-color: #d1e7dd; border: 1px solid #badbcc; border-radius: 4px; padding: 2px 5px; margin-top: 3px; line-height: 1.2; display: inline-block; }
            .rhescala-badge-info { font-size: 10px; font-weight: 600; color: #055160; background-color: #cff4fc; border: 1px solid #b6effb; border-radius: 4px; padding: 2px 5px; margin-top: 3px; line-height: 1.2; display: inline-block; }
            .rhescala-badge-div { font-size: 10px; font-weight: 700; color: #664d03; background-color: #fff3cd; border: 1px solid #ffda6a; border-radius: 4px; padding: 3px 5px; margin-top: 3px; line-height: 1.25; }
            .rhescala-badge-erro { font-size: 10px; font-weight: 700; color: #842029; background-color: #f8d7da; border: 1px solid #f1aeb5; border-radius: 4px; padding: 3px 5px; margin-top: 3px; line-height: 1.25; }
            #sinergy-resumo { margin: 8px 0; padding: 8px 10px; background: #f8f9fa; border: 1px solid #dee2e6; border-radius: 6px; font-size: 12px; color: #212529; }
            #sinergy-resumo b { color: #212529; }
            .sinergy-rhescala-bar { margin-top: 6px; padding-top: 6px; border-top: 1px dashed #ced4da; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 11px; }
            .sinergy-rh-btn { padding: 3px 8px !important; font-size: 11px !important; font-weight: 700 !important; border-radius: 4px !important; cursor: pointer !important; border: 1px solid #0d9488 !important; background: #0d9488 !important; color: #ffffff !important; }
            .sinergy-rh-btn:hover { background: #0f766e !important; border-color: #0f766e !important; }
            .sinergy-rh-btn-sec { padding: 3px 7px !important; font-size: 11px !important; font-weight: 600 !important; border-radius: 4px !important; cursor: pointer !important; border: 1px solid #ced4da !important; background: #ffffff !important; color: #495057 !important; }
            .sinergy-rh-btn-sec:hover { background: #e9ecef !important; }
            .sinergy-rh-select { padding: 2px 6px !important; font-size: 11px !important; border: 1px solid #ced4da !important; border-radius: 4px !important; background: #ffffff !important; color: #212529 !important; max-width: 240px; }
            .painel-atalhos-sinergy { display: block !important; visibility: visible !important; opacity: 1 !important; margin-bottom: 8px !important; padding: 8px !important; background: #f8f9fa !important; border: 1px solid #dee2e6 !important; border-radius: 6px !important; color: #212529 !important; }
            .painel-atalhos-sinergy * { visibility: visible !important; opacity: 1 !important; }
            .sinergy-atalho-titulo, .sinergy-atalho-titulo b, .sinergy-atalho-titulo span { font-size: 11px !important; font-weight: bold !important; color: #212529 !important; line-height: 1.4 !important; display: block !important; }
            .sinergy-atalho-rhescala { font-size: 11px !important; font-weight: 700 !important; color: #0f766e !important; background: #ccfbf1 !important; border: 1px solid #99f6e4 !important; border-radius: 4px !important; padding: 4px 6px !important; margin: 4px 0 6px 0 !important; display: block !important; }
            .sinergy-atalho-btn { margin: 2px 3px 2px 0 !important; padding: 3px 7px !important; font-size: 11px !important; font-weight: 600 !important; border: 1px solid #1ab394 !important; background: #ffffff !important; color: #0f766e !important; border-radius: 4px !important; cursor: pointer !important; opacity: 1 !important; visibility: visible !important; }
            .sinergy-atalho-btn:hover { background: #1ab394 !important; color: #ffffff !important; }
            .sinergy-atalho-btn.sinergy-atalho-sugerido { background: #1ab394 !important; color: #ffffff !important; border-color: #1ab394 !important; font-weight: 700 !important; }
            .sinergy-atalho-btn.sinergy-atalho-sugerido:hover { background: #0f766e !important; color: #ffffff !important; border-color: #0f766e !important; }
        `;
        document.head.appendChild(style);
    }

    function atualizarResumo(totalSaldoMin, nErro, nAtencao, nAviso, nDivRhescala, nLinhas, dadosRhescala, colabTela, matchInfo) {
        const tbody = document.querySelector('#tblEmpresaBody');
        if (!tbody) return;
        let painel = document.getElementById('sinergy-resumo');
        if (!painel) {
            painel = document.createElement('div');
            painel.id = 'sinergy-resumo';
            const tabela = tbody.closest('table') || tbody.parentElement;
            if (tabela && tabela.parentElement) tabela.parentElement.insertBefore(painel, tabela);
            else tbody.parentElement.insertBefore(painel, tbody);
        }

        const resumoRh = dadosRhescala && matchInfo && matchInfo.colaborador
            ? `&nbsp;|&nbsp; <span style="color:${nDivRhescala > 0 ? '#b91c1c' : '#0f766e'};font-weight:bold">📅 ${nDivRhescala} divergência(s) Rhescala</span>`
            : '';

        painel.innerHTML = `
            <div>
                <b>Resumo SinergyRH v10.1:</b> ${nLinhas} dias &nbsp;|&nbsp; Saldo total <b>${paraHoraStr(totalSaldoMin)}</b> &nbsp;|&nbsp;
                <span style="color:#dc3545">🔴 ${nErro} erro(s)</span> &nbsp;
                <span style="color:#856404">🟡 ${nAtencao} incompleto(s)</span> &nbsp;
                <span style="color:#fd7e14">🟠 ${nAviso} turno(s) deslocado(s)</span>
                ${resumoRh}
            </div>
        `;

        // Barra de integração Rhescala
        const bar = document.createElement('div');
        bar.className = 'sinergy-rhescala-bar';

        const fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.accept = '.json,application/json';
        fileInput.style.display = 'none';
        fileInput.onchange = (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = (ev) => {
                try {
                    const parsed = JSON.parse(String(ev.target.result || ''));
                    if (!parsed || parsed.system !== 'rhescala-ponto' || !Array.isArray(parsed.colaboradores)) {
                        alert('Arquivo inválido. Use o JSON gerado em "Exportar Ponto SinergyRH (.json)" no Rhescala.');
                        return;
                    }
                    salvarDadosRhescala(parsed);
                    analisarTabela();
                } catch (err) {
                    alert('Erro ao ler JSON do Rhescala: ' + (err && err.message ? err.message : err));
                }
            };
            reader.readAsText(file, 'utf-8');
        };

        const btnImport = document.createElement('button');
        btnImport.type = 'button';
        btnImport.className = 'sinergy-rh-btn';
        btnImport.innerText = dadosRhescala ? '🔄 Atualizar JSON Rhescala' : '📂 Importar JSON Rhescala';
        btnImport.onclick = () => fileInput.click();
        bar.appendChild(fileInput);
        bar.appendChild(btnImport);

        if (dadosRhescala) {
            const periodoTxt = dadosRhescala.periodo
                ? `${dadosRhescala.periodo.inicio} a ${dadosRhescala.periodo.fim}`
                : 'Período não informado';

            const statusSpan = document.createElement('span');
            if (matchInfo && matchInfo.colaborador) {
                const c = matchInfo.colaborador;
                const tagMetodo = matchInfo.metodo === 'matricula' ? 'matrícula' : matchInfo.metodo === 'manual' ? 'vínculo manual' : 'nome';
                statusSpan.innerHTML = `<span style="color:#0f766e;font-weight:bold">✅ Rhescala (${periodoTxt}):</span> <b>${c.nome}</b>${c.matricula ? ` (Mat. ${c.matricula})` : ''} <span style="color:#6c757d">[via ${tagMetodo}]</span>`;
            } else {
                statusSpan.innerHTML = `<span style="color:#b45309;font-weight:bold">⚠️ Rhescala (${periodoTxt}):</span> colaborador ${colabTela ? `<b>${colabTela.matricula} - ${colabTela.nome}</b>` : 'da tela'} não encontrado automaticamente`;
            }
            bar.appendChild(statusSpan);

            // Seletor rápido de vínculo (útil caso não case ou queira ajustar manualmente)
            if (colabTela && dadosRhescala.colaboradores.length > 0) {
                const sel = document.createElement('select');
                sel.className = 'sinergy-rh-select';
                sel.title = 'Vincular manualmente este funcionário do SinergyRH a um colaborador do JSON Rhescala';

                const optAuto = document.createElement('option');
                optAuto.value = '';
                optAuto.text = matchInfo && matchInfo.colaborador ? 'Trocar vínculo...' : 'Selecionar no Rhescala...';
                sel.appendChild(optAuto);

                const ordenados = [...dadosRhescala.colaboradores].sort((a, b) => a.nome.localeCompare(b.nome));
                ordenados.forEach(c => {
                    const opt = document.createElement('option');
                    opt.value = c.id;
                    opt.text = `${c.nome}${c.matricula ? ` (${c.matricula})` : ''}`;
                    if (matchInfo && matchInfo.colaborador && matchInfo.colaborador.id === c.id) {
                        opt.selected = true;
                    }
                    sel.appendChild(opt);
                });

                sel.onchange = () => {
                    salvarVinculoManual(colabTela.chave, sel.value || null);
                    analisarTabela();
                };
                bar.appendChild(sel);
            }

            const btnLimpar = document.createElement('button');
            btnLimpar.type = 'button';
            btnLimpar.className = 'sinergy-rh-btn-sec';
            btnLimpar.innerText = '✕ Limpar';
            btnLimpar.title = 'Remover JSON do Rhescala salvo neste navegador';
            btnLimpar.onclick = () => {
                limparDadosRhescala();
                analisarTabela();
            };
            bar.appendChild(btnLimpar);
        } else {
            const dica = document.createElement('span');
            dica.style.color = '#6c757d';
            dica.innerText = 'Exporte a folha (16 a 15) no Rhescala e importe aqui para conferir folgas e horários automaticamente.';
            bar.appendChild(dica);
        }

        painel.appendChild(bar);
    }

    // =========================================================================
    // PARTE 1: ANALISADOR DA TABELA
    // =========================================================================
    function analisarTabela() {
        if (analisandoTabela) return;
        const tbody = document.querySelector('#tblEmpresaBody');
        if (!tbody) return;
        const linhas = tbody.querySelectorAll('tr');
        if (linhas.length === 0) return;

        analisandoTabela = true;
        if (observerTabela) observerTabela.disconnect();

        try {
            for (const k of Object.keys(mapaRegistrosPorData)) delete mapaRegistrosPorData[k];

            const dadosRhescala = carregarDadosRhescala();
            const colabTela = identificarColaboradorNaTela();
            const matchInfo = encontrarColaboradorRhescala(colabTela, dadosRhescala);
            const colabRhescala = matchInfo.colaborador;

            let totalSaldo = 0;
            let nErro = 0, nAtencao = 0, nAviso = 0, nDivRhescala = 0;

            linhas.forEach(linha => {
                try {
                    const resultado = analisarLinha(linha, colabRhescala);
                    if (!resultado) return;
                    if (resultado.saldoMin !== null && resultado.saldoMin !== undefined) totalSaldo += resultado.saldoMin;
                    if (resultado.nivel === 'erro') nErro++;
                    else if (resultado.nivel === 'atencao') nAtencao++;
                    else if (resultado.nivel === 'aviso') nAviso++;
                    if (resultado.divergenciaRhescala) nDivRhescala++;
                } catch (e) {
                    log('Erro ao analisar linha, pulando:', e);
                }
            });

            atualizarResumo(totalSaldo, nErro, nAtencao, nAviso, nDivRhescala, linhas.length, dadosRhescala, colabTela, matchInfo);
        } finally {
            analisandoTabela = false;
            if (observerTabela && tbody) {
                observerTabela.observe(tbody, { childList: true, subtree: true });
            }
        }
    }

    function analisarLinha(linha, colabRhescala) {
        const colunas = linha.querySelectorAll('td');
        if (colunas.length < 5) return null;

        linha.classList.remove('sinergy-row-erro', 'sinergy-row-atencao', 'sinergy-row-aviso');
        linha.style.backgroundColor = '';
        linha.style.borderLeft = '';
        linha.removeAttribute('title');
        linha.querySelectorAll('.alerta-sinergy-badge, .rhescala-badge-ok, .rhescala-badge-info, .rhescala-badge-div, .rhescala-badge-erro').forEach(b => b.remove());

        const celulaHoras = colunas[4];
        if (!celulaHoras.dataset.originalHoras) {
            const bruto = celulaHoras.innerText.trim().split('\n')[0].trim();
            celulaHoras.dataset.originalHoras = bruto;
        }
        const textoHorasTrab = celulaHoras.dataset.originalHoras;
        const minTrabalhados = paraMinutos(textoHorasTrab);

        const textoDataCol = colunas[0].innerText.trim().toLowerCase();
        const matchData = textoDataCol.match(/\d{2}\/\d{2}\/\d{4}/);
        const dataChave = matchData ? matchData[0] : (linha.getAttribute('data-data') || '');
        const isDomingo = isDomingoPorData(dataChave, textoDataCol);

        const spanHorario = colunas[1].querySelector('#codigoHorario');
        if (!spanHorario) return null;

        const codigoTexto = spanHorario.innerText.trim().toUpperCase();
        const tooltipHorario = (spanHorario.getAttribute('data-original-title') || spanHorario.getAttribute('title') || '').trim();

        const isFeriado = codigoTexto.includes('FER');
        const isAfastamentoOuFolga = CONFIG.codigosFolga.some(c => codigoTexto.includes(c)) ||
            tooltipHorario.toLowerCase().includes('descanso') ||
            tooltipHorario.toLowerCase().includes('folga');

        const parsedEscala = parseHorarios(tooltipHorario);
        const horariosEscala = parsedEscala ? parsedEscala.strs : [];
        const entradaPrevistaMin = parsedEscala ? parsedEscala.inicioMin : null;
        const saidaPrevistaMin = parsedEscala ? parsedEscala.fimMin : null;
        const jornadaPrevistaEscala = parsedEscala ? parsedEscala.jornadaMin : null;

        const inputsRegistro = colunas[2].querySelectorAll('input.horario.registro');
        const batidasValidas = [];
        inputsRegistro.forEach(input => {
            const val = (input.value || '').trim();
            if (/^\d{2}:\d{2}(:\d{2})?$/.test(val)) batidasValidas.push(val.substring(0, 5));
        });

        const metasDia = metasDaData(dataChave);
        let metaMinutos = metasDia.padrao;
        if (isFeriado) metaMinutos = metasDia.feriado;
        else if (isDomingo) metaMinutos = metasDia.domingo;
        else if (jornadaPrevistaEscala !== null) metaMinutos = jornadaPrevistaEscala;

        const diaRhescala = (colabRhescala && dataChave && colabRhescala.dias) ? colabRhescala.dias[dataChave] || null : null;

        if (dataChave) {
            mapaRegistrosPorData[dataChave] = {
                batidasStr: batidasValidas,
                batidasMin: batidasValidas.map(paraMinutos).filter(v => v !== null),
                isDomingo,
                isFeriado,
                is5x2: isRegime5x2(dataChave),
                metaMinutos,
                jornadaEscala: jornadaPrevistaEscala,
                diaRhescala
            };
        }

        const problemas = [];
        let nivel = null; // 'erro' | 'atencao' | 'aviso'
        let saldoMin = null;

        // REGRA A: Marcações em dia de Folga/DSR
        if (isAfastamentoOuFolga && batidasValidas.length > 0) {
            problemas.push(`🚨 Marcações em dia de Folga/DSR (${codigoTexto})! Troque o horário para não gerar Banco de Horas indevido`);
            nivel = 'erro';
        }
        // REGRA B: Escala de 7h20 cadastrada num Domingo
        else if (isDomingo && !isAfastamentoOuFolga && !isFeriado && jornadaPrevistaEscala !== null && jornadaPrevistaEscala !== metasDia.domingo) {
            problemas.push(`🚨 Erro de Escala no Domingo: Horário ${codigoTexto} tem jornada de ${paraHoraStr(jornadaPrevistaEscala).replace('+', '')} (Domingo deve ser ${paraHoraStr(metasDia.domingo).replace('+', '')}!)`);
            nivel = 'erro';
        }
        // REGRA C: Escala normal sem marcações
        else if (!isAfastamentoOuFolga && !isFeriado && horariosEscala.length >= 2 && batidasValidas.length === 0) {
            problemas.push(`Sem marcações para o horário ${codigoTexto} (Colocar DSR/Folga ou verificar falta)`);
            nivel = 'erro';
        }
        // REGRA D: Número ímpar de batidas
        else if (batidasValidas.length > 0 && batidasValidas.length % 2 !== 0) {
            problemas.push(`Número ímpar de marcações (${batidasValidas.length} batidas)`);
            nivel = 'erro';
        }
        // REGRA E: Análise de Turno
        else if (batidasValidas.length >= 2 && !isAfastamentoOuFolga) {
            const primeiraEntradaMin = paraMinutos(batidasValidas[0]);
            let ultimaSaidaMin = paraMinutos(batidasValidas[batidasValidas.length - 1]);
            if (primeiraEntradaMin !== null && ultimaSaidaMin !== null) {
                if (ultimaSaidaMin < primeiraEntradaMin) ultimaSaidaMin += 1440;
                if (entradaPrevistaMin !== null && saidaPrevistaMin !== null) {
                    const diffEntrada = primeiraEntradaMin - entradaPrevistaMin;
                    const diffSaida = ultimaSaidaMin - saidaPrevistaMin;
                    if (Math.abs(diffEntrada) > CONFIG.toleranciaTurnoEntrada || diffSaida < -CONFIG.toleranciaTurnoSaida) {
                        problemas.push(`Turno deslocado: Escala (${parsedEscala ? parsedEscala.strs[0] : '--'} às ${parsedEscala ? parsedEscala.strs[parsedEscala.strs.length - 1] : '--'}) ≠ Registro (${batidasValidas[0]} às ${batidasValidas[batidasValidas.length - 1]})`);
                        nivel = 'aviso';
                    }
                }
            }
        }

        // SALDO NA COLUNA HORAS TRABALHADAS
        if (!isAfastamentoOuFolga && batidasValidas.length >= 2 && minTrabalhados !== null) {
            const diferencaMinutos = minTrabalhados - metaMinutos;
            saldoMin = diferencaMinutos;
            const textoSaldo = paraHoraStr(diferencaMinutos);
            const metaTxt = paraHoraStr(metaMinutos).replace('+', '');
            if (Math.abs(diferencaMinutos) > CONFIG.toleranciaMinutos) {
                const classe = diferencaMinutos > 0 ? 'sinergy-saldo-pos' : 'sinergy-saldo-neg';
                celulaHoras.innerHTML = `<span class="${classe}" title="Trabalhou ${textoHorasTrab} (Meta: ${metaTxt})">${textoHorasTrab} <br><small>(${textoSaldo})</small></span>`;
                if (diferencaMinutos < 0 && !nivel) {
                    nivel = 'atencao';
                    problemas.push(`Jornada incompleta: Saldo ${textoSaldo} em relação à meta de ${metaTxt}`);
                }
            } else {
                celulaHoras.innerHTML = `<span class="sinergy-saldo-ok" title="Dentro da tolerância de ${CONFIG.toleranciaMinutos} min">${textoHorasTrab} <br><small>(00:00)</small></span>`;
                saldoMin = 0;
            }
        }

        // =====================================================================
        // CONFERÊNCIA RHESCALA (v10)
        // =====================================================================
        let badgeRhescala = null;
        let divergenciaRhescala = false;

        if (diaRhescala) {
            const tipo = diaRhescala.tipo;
            const label = diaRhescala.label || tipo;

            if (TIPOS_AUSENCIA_RHESCALA.has(tipo)) {
                if (batidasValidas.length > 0) {
                    divergenciaRhescala = true;
                    if (!nivel) nivel = 'erro';
                    badgeRhescala = {
                        cls: 'rhescala-badge-erro',
                        txt: `📅 Rhescala: ${label} (${tipo}) — mas há batidas registradas!`
                    };
                } else if (!isAfastamentoOuFolga && !(tipo === 'LF' && isFeriado)) {
                    divergenciaRhescala = true;
                    if (!nivel) nivel = 'aviso';
                    badgeRhescala = {
                        cls: 'rhescala-badge-erro',
                        txt: `📅 Rhescala: ${label} (${tipo}) — ajustar no SinergyRH (está ${codigoTexto})`
                    };
                } else {
                    badgeRhescala = {
                        cls: 'rhescala-badge-ok',
                        txt: `✓ Rhescala: ${label}`
                    };
                }
            } else if (tipo === 'T') {
                const faixaRh = diaRhescala.inicio && diaRhescala.fim ? `${diaRhescala.inicio}–${diaRhescala.fim}` : '';
                if (isAfastamentoOuFolga) {
                    divergenciaRhescala = true;
                    if (!nivel) nivel = 'erro';
                    badgeRhescala = {
                        cls: 'rhescala-badge-erro',
                        txt: `📅 Rhescala: Trabalho${faixaRh ? ` (${faixaRh})` : ''} — SinergyRH está como Folga/DSR (${codigoTexto})`
                    };
                } else if (diaRhescala.inicio && diaRhescala.fim && parsedEscala) {
                    const sinIni = parsedEscala.strs[0];
                    const sinFim = parsedEscala.strs[parsedEscala.strs.length - 1];
                    if (sinIni !== diaRhescala.inicio || sinFim !== diaRhescala.fim) {
                        divergenciaRhescala = true;
                        if (!nivel) nivel = 'aviso';
                        badgeRhescala = {
                            cls: 'rhescala-badge-div',
                            txt: `📅 Rhescala: ${diaRhescala.inicio} às ${diaRhescala.fim} ≠ SinergyRH (${sinIni} às ${sinFim})`
                        };
                    } else {
                        badgeRhescala = {
                            cls: 'rhescala-badge-ok',
                            txt: `✓ Rhescala: ${faixaRh}`
                        };
                    }
                } else if (faixaRh) {
                    badgeRhescala = {
                        cls: 'rhescala-badge-info',
                        txt: `📅 Rhescala: ${faixaRh}`
                    };
                }
            } else if (tipo === 'N/A') {
                if (batidasValidas.length > 0 || !isAfastamentoOuFolga) {
                    divergenciaRhescala = true;
                    if (!nivel) nivel = 'aviso';
                    badgeRhescala = {
                        cls: 'rhescala-badge-div',
                        txt: `📅 Rhescala: Fora de vigência (N/A)`
                    };
                }
            }
        }

        if (problemas.length > 0 || divergenciaRhescala) {
            if (nivel === 'erro') linha.classList.add('sinergy-row-erro');
            else if (nivel === 'atencao') linha.classList.add('sinergy-row-atencao');
            else if (nivel === 'aviso') linha.classList.add('sinergy-row-aviso');

            const tooltipMsgs = [...problemas];
            if (divergenciaRhescala && badgeRhescala) tooltipMsgs.push(badgeRhescala.txt);
            linha.title = '⚠️ ' + problemsJoinSafely(tooltipMsgs);
        }

        if (problemas.length > 0) {
            const badge = document.createElement('div');
            badge.className = 'alerta-sinergy-badge';
            badge.innerText = problemsJoinSafely(problemas);
            colunas[1].appendChild(badge);
        }

        if (badgeRhescala) {
            const rhEl = document.createElement('div');
            rhEl.className = badgeRhescala.cls;
            rhEl.innerText = badgeRhescala.txt;
            colunas[1].appendChild(rhEl);
        }

        return { saldoMin, nivel, divergenciaRhescala };
    }

    // =========================================================================
    // PARTE 2: MODAL DE TROCA DE HORÁRIO
    // =========================================================================
    function classificarOpcaoFavorita(textoOriginal) {
        const txt = String(textoOriginal || '').trim().toUpperCase();
        if (txt.includes('DESCANSO SEMANAL REMUNERADO') || txt === 'CURSO' || txt === 'COMPENSADO') {
            return { favorito: true, etiqueta: '📌 DSR / CURSO' };
        }
        const parsed = parseHorarios(textoOriginal);
        if (!parsed) return { favorito: false };
        const inicio = parsed.strs[0];
        const fim = parsed.strs[parsed.strs.length - 1];
        const fav = CONFIG.favoritos.find(f => f.inicio === inicio && f.fim === fim);
        if (fav) return { favorito: true, etiqueta: fav.etiqueta };
        return { favorito: false };
    }

    function encontrarSelectModal() {
        const selects = document.querySelectorAll('select');
        for (const sel of selects) {
            if (sel.options.length > 50) {
                const textoOpcoes = Array.from(sel.options).slice(0, 15).map(o => o.text).join(' ');
                if (textoOpcoes.includes('Descanso Semanal Remunerado') && /\d{2}:\d{2}/.test(textoOpcoes)) {
                    const rect = sel.getBoundingClientRect();
                    const visivel = (rect.width > 0 && rect.height > 0) || sel.offsetParent !== null;
                    if (visivel) return sel;
                }
            }
        }
        return null;
    }

    function obterDataDoModal(selectHorario) {
        const container = selectHorario.closest('.modal-content, .modal, form, div.panel') || document.body;
        const inputs = container.querySelectorAll('input[type="text"], input:not([type="hidden"])');
        for (const inp of inputs) {
            const v = (inp.value || '').trim();
            if (/^\d{2}\/\d{2}\/\d{4}$/.test(v)) return v;
        }
        return null;
    }

    function encontrarOpcaoPorRhescala(diaRh, todasOpcoes, almocoSaiReal) {
        if (!diaRh) return null;

        if (['F', 'FF', 'DO', 'LF'].includes(diaRh.tipo)) {
            const optDsr = todasOpcoes.find(o => o.dataset.textoOriginal.toUpperCase().includes('DESCANSO SEMANAL REMUNERADO'));
            return optDsr ? { opt: optDsr, motivo: `Rhescala: ${diaRh.label}` } : null;
        }

        if (diaRh.tipo === 'C') {
            const optCurso = todasOpcoes.find(o => o.dataset.textoOriginal.trim().toUpperCase() === 'CURSO');
            return optCurso ? { opt: optCurso, motivo: 'Rhescala: Curso' } : null;
        }

        if (diaRh.tipo === 'T' && diaRh.inicio && diaRh.fim) {
            const matches = [];
            todasOpcoes.forEach(opt => {
                const parsed = parseHorarios(opt.dataset.textoOriginal);
                if (!parsed) return;
                if (parsed.strs[0] === diaRh.inicio && parsed.strs[parsed.strs.length - 1] === diaRh.fim) {
                    matches.push({ opt, parsed });
                }
            });
            if (matches.length === 1) {
                return { opt: matches[0].opt, motivo: `Rhescala: ${diaRh.inicio}–${diaRh.fim}` };
            }
            if (matches.length > 1) {
                // Desempata pela saída de almoço real (se houver batidas) ou favorito
                let best = matches[0];
                let bestScore = Infinity;
                matches.forEach(m => {
                    let score = 0;
                    if (almocoSaiReal !== null && m.parsed.almocoSaidaMin !== null) {
                        score += Math.abs(almocoSaiReal - m.parsed.almocoSaidaMin);
                    }
                    if (classificarOpcaoFavorita(m.opt.dataset.textoOriginal).favorito) score -= 10;
                    if (score < bestScore) {
                        bestScore = score;
                        best = m;
                    }
                });
                return { opt: best.opt, motivo: `Rhescala: ${diaRh.inicio}–${diaRh.fim}` };
            }
        }

        return null;
    }

    function otimizarModalTrocaHorario(force) {
        const selectHorario = encontrarSelectModal();
        if (!selectHorario) return;

        const dataModal = obterDataDoModal(selectHorario);
        if (!dataModal) return;
        if (!force && selectHorario.dataset.otimizadoParaData === dataModal) return;
        selectHorario.dataset.otimizadoParaData = dataModal;

        const container = selectHorario.closest('.modal-content, .modal, form') || document.body;
        const selectsModal = container.querySelectorAll('select');
        selectsModal.forEach(s => {
            if (s !== selectHorario && s.options.length <= 10) {
                for (let i = 0; i < s.options.length; i++) {
                    if (s.options[i].text.includes('Horário do Dia')) {
                        if (s.selectedIndex === 0 || s.value === '' || s.options[s.selectedIndex].text.includes('Selecione')) {
                            s.selectedIndex = i;
                            s.dispatchEvent(new Event('change', { bubbles: true }));
                        }
                        break;
                    }
                }
            }
        });

        const todasOpcoes = Array.from(selectHorario.querySelectorAll('option'));
        todasOpcoes.forEach(opt => {
            if (!opt.dataset.textoOriginal) opt.dataset.textoOriginal = opt.text.trim();
            opt.text = opt.dataset.textoOriginal;
            opt.style.backgroundColor = '';
            opt.style.fontWeight = '';
            opt.style.color = '';
        });

        Array.from(selectHorario.querySelectorAll('optgroup')).forEach(og => og.remove());

        const dadosDia = mapaRegistrosPorData[dataModal] || null;
        const batidasMin = dadosDia ? dadosDia.batidasMin : [];
        const batidasStr = dadosDia ? dadosDia.batidasStr : [];
        const isDomingoModal = dadosDia ? dadosDia.isDomingo : false;
        const diaRhModal = dadosDia ? dadosDia.diaRhescala : null;
        const metasModal = metasDaData(dataModal);
        const metaJornadaModal = (dadosDia && dadosDia.metaMinutos) || (isDomingoModal ? metasModal.domingo : metasModal.padrao);
        const is5x2Modal = isRegime5x2(dataModal);
        const almocoSaiReal = batidasMin.length >= 4 ? batidasMin[1] : null;

        let melhorOpcaoBatidas = null;
        let menorDiferenca = Infinity;

        if (batidasMin.length >= 2) {
            const entReal = batidasMin[0];
            let saiReal = batidasMin[batidasMin.length - 1];
            if (saiReal < entReal) saiReal += 1440;

            const candidatos = [];
            todasOpcoes.forEach(opt => {
                const txt = opt.dataset.textoOriginal;
                const parsed = parseHorarios(txt);
                if (!parsed) return;
                if (parsed.inicioMin === null || parsed.fimMin === null || parsed.jornadaMin === null) return;
                candidatos.push({ opt, txt, parsed });
            });
            const comMetaExata = candidatos.filter(c => c.parsed.jornadaMin === metaJornadaModal);
            const listaParaPontuar = comMetaExata.length ? comMetaExata : candidatos;

            listaParaPontuar.forEach(({ opt, txt, parsed }) => {
                const entOpcao = parsed.inicioMin;
                const saiOpcao = parsed.fimMin;
                const almocoOpcao = parsed.almocoSaidaMin;
                const jornadaOpcao = parsed.jornadaMin;

                let diff = Math.abs(entReal - entOpcao) * 3;
                if (almocoSaiReal !== null && almocoOpcao !== null) diff += Math.abs(almocoSaiReal - almocoOpcao) * 2;
                const diffSaida = saiReal - saiOpcao;
                if (diffSaida <= 0) diff += Math.abs(diffSaida) * 1.0;
                else diff += Math.min(Math.abs(diffSaida), 60) * 0.25;

                if (!comMetaExata.length) diff += Math.abs(jornadaOpcao - metaJornadaModal) * 5;
                if (classificarOpcaoFavorita(txt).favorito) diff -= 15;

                if (diff < menorDiferenca) {
                    menorDiferenca = diff;
                    melhorOpcaoBatidas = opt;
                }
            });
        } else if (batidasMin.length === 0 && dadosDia) {
            melhorOpcaoBatidas = todasOpcoes.find(o => o.dataset.textoOriginal.toUpperCase().includes('DESCANSO SEMANAL REMUNERADO')) || null;
        }

        const sugestaoRh = encontrarOpcaoPorRhescala(diaRhModal, todasOpcoes, almocoSaiReal);
        const opcaoRhescala = sugestaoRh ? sugestaoRh.opt : null;
        const melhorOpcao = melhorOpcaoBatidas || opcaoRhescala;
        const origemSugestao = (!melhorOpcaoBatidas && sugestaoRh) ? sugestaoRh.motivo : null;

        const optSelecione = todasOpcoes.find(o => o.dataset.textoOriginal.toLowerCase().includes('selecione'));

        const grupoSugerido = document.createElement('optgroup');
        grupoSugerido.label = origemSugestao
            ? `🎯 SUGESTÃO (${origemSugestao})`
            : `🎯 SUGESTÃO P/ ${isDomingoModal ? 'DOMINGO' : 'O DIA'} (meta ${paraHoraStr(metaJornadaModal).replace('+', '')}) (${batidasStr.length ? batidasStr.join(' ') : 'Sem batidas'})`;

        const grupoFavoritos = document.createElement('optgroup');
        grupoFavoritos.label = '⭐ HORÁRIOS MAIS USADOS (FAVORITOS)';

        const grupoOutros = document.createElement('optgroup');
        grupoOutros.label = '📋 OUTROS HORÁRIOS CADASTRADOS';

        todasOpcoes.forEach(opt => {
            if (opt === optSelecione) return;
            const txtOrig = opt.dataset.textoOriginal;
            const infoFav = classificarOpcaoFavorita(txtOrig);
            if (opt === melhorOpcao) {
                opt.text = `🎯 [SUGERIDO] ${txtOrig}`;
                opt.style.backgroundColor = '#d4edda';
                opt.style.color = '#155724';
                opt.style.fontWeight = 'bold';
                grupoSugerido.appendChild(opt);
            } else if (infoFav.favorito) {
                opt.text = `${infoFav.etiqueta} ➔ ${txtOrig}`;
                opt.style.backgroundColor = '#fff3cd';
                opt.style.fontWeight = 'bold';
                grupoFavoritos.appendChild(opt);
            } else {
                grupoOutros.appendChild(opt);
            }
        });

        selectHorario.innerHTML = '';
        if (optSelecione) selectHorario.appendChild(optSelecione);
        if (melhorOpcao) selectHorario.appendChild(grupoSugerido);
        if (grupoFavoritos.children.length) selectHorario.appendChild(grupoFavoritos);
        if (grupoOutros.children.length) selectHorario.appendChild(grupoOutros);

        if (melhorOpcao) {
            selectHorario.style.border = '2px solid #28a745';
            selectHorario.style.backgroundColor = '#f4fff6';
        }

        let painelBotoes = selectHorario.parentElement.querySelector('.painel-atalhos-sinergy');
        if (painelBotoes) painelBotoes.remove();

        painelBotoes = document.createElement('div');
        painelBotoes.className = 'painel-atalhos-sinergy';

        const tituloAtalhos = document.createElement('div');
        tituloAtalhos.className = 'sinergy-atalho-titulo';
        tituloAtalhos.style.setProperty('color', '#212529', 'important');
        tituloAtalhos.style.setProperty('background', 'transparent', 'important');
        tituloAtalhos.innerHTML = dataModal && batidasStr.length
            ? `⚡ <b>Atalhos Rápidos</b> | ${dataModal} ${isDomingoModal ? `<span style="color:#d9534f">(DOMINGO - ${paraHoraStr(metasModal.domingo).replace('+', '')})</span>` : ''}: <span style="color:#007bff">${batidasStr.join(' - ')}</span>`
            : `⚡ <b>Atalhos Rápidos (Clique para selecionar):</b>`;
        painelBotoes.appendChild(tituloAtalhos);

        if (diaRhModal) {
            const bannerRh = document.createElement('div');
            bannerRh.className = 'sinergy-atalho-rhescala';
            const faixa = diaRhModal.inicio && diaRhModal.fim ? ` (${diaRhModal.inicio} às ${diaRhModal.fim})` : '';
            bannerRh.innerText = `📅 Rhescala (${dataModal}): ${diaRhModal.label}${faixa}`;
            painelBotoes.appendChild(bannerRh);
        }

        if (melhorOpcao) {
            const txtSugerido = (melhorOpcao.dataset.textoOriginal || '').trim();
            const parsedSugerido = parseHorarios(txtSugerido);
            const rotuloSugerido = parsedSugerido && parsedSugerido.strs.length >= 2
                ? `${parsedSugerido.strs[0]} às ${parsedSugerido.strs[parsedSugerido.strs.length - 1]}`
                : txtSugerido;
            const btnSugerido = document.createElement('button');
            btnSugerido.type = 'button';
            btnSugerido.className = 'sinergy-atalho-btn sinergy-atalho-sugerido';
            btnSugerido.innerText = origemSugestao
                ? `🎯 Sugerido (Rhescala): ${rotuloSugerido}`
                : `🎯 Sugerido: ${rotuloSugerido}`;
            btnSugerido.title = `Aplicar horário sugerido: ${txtSugerido}`;
            btnSugerido.style.setProperty('color', '#ffffff', 'important');
            btnSugerido.style.setProperty('background', '#1ab394', 'important');
            btnSugerido.style.setProperty('border-color', '#1ab394', 'important');
            btnSugerido.onclick = () => {
                selectHorario.value = melhorOpcao.value;
                selectHorario.dispatchEvent(new Event('change', { bubbles: true }));
            };
            painelBotoes.appendChild(btnSugerido);
        }

        if (opcaoRhescala && opcaoRhescala !== melhorOpcao) {
            const txtRh = (opcaoRhescala.dataset.textoOriginal || '').trim();
            const parsedRh = parseHorarios(txtRh);
            const rotuloRh = parsedRh && parsedRh.strs.length >= 2
                ? `${parsedRh.strs[0]} às ${parsedRh.strs[parsedRh.strs.length - 1]}`
                : txtRh;
            const btnRh = document.createElement('button');
            btnRh.type = 'button';
            btnRh.className = 'sinergy-atalho-btn';
            btnRh.innerText = `📅 Rhescala: ${rotuloRh}`;
            btnRh.title = `Aplicar horário previsto no Rhescala: ${txtRh}`;
            btnRh.style.setProperty('color', '#ffffff', 'important');
            btnRh.style.setProperty('background', '#0d9488', 'important');
            btnRh.style.setProperty('border-color', '#0d9488', 'important');
            btnRh.onclick = () => {
                selectHorario.value = opcaoRhescala.value;
                selectHorario.dispatchEvent(new Event('change', { bubbles: true }));
            };
            painelBotoes.appendChild(btnRh);
        }

        const atalhosTurnos = is5x2Modal ? [
            { label: 'Abertura 10:00 às 19:24', match: (t, p) => p && p.strs[0] === '10:00' && p.strs[p.strs.length - 1] === '19:24' },
            { label: 'Fechamento 12:36 às 22:00', match: (t, p) => p && p.strs[0] === '12:36' && p.strs[p.strs.length - 1] === '22:00' },
            { label: '☀️ Dom 11:50 às 21:14', match: (t, p) => p && p.strs[0] === '11:50' && p.strs[p.strs.length - 1] === '21:14' }
        ] : [
            { label: '10:00 às 18:20', match: (t, p) => p && p.strs[0] === '10:00' && p.strs[p.strs.length - 1] === '18:20' },
            { label: '12:00 às 20:20', match: (t, p) => p && p.strs[0] === '12:00' && p.strs[p.strs.length - 1] === '20:20' },
            { label: '13:40 às 22:00', match: (t, p) => p && p.strs[0] === '13:40' && p.strs[p.strs.length - 1] === '22:00' },
            { label: '☀️ Dom 12h-20h', match: (t, p) => p && p.strs[0] === '12:00' && p.strs[p.strs.length - 1] === '20:00' },
            { label: '☀️ Dom 13h-21h', match: (t, p) => p && p.strs[0] === '13:00' && p.strs[p.strs.length - 1] === '21:00' }
        ];
        const atalhosDesejados = [
            ...atalhosTurnos,
            { label: 'Aprendiz 10h-16h15', match: (t, p) => p && p.strs[0] === '10:00' && p.strs[p.strs.length - 1] === '16:15' },
            { label: 'CURSO', match: (t) => t.trim().toUpperCase() === 'CURSO' },
            { label: 'DSR (Folga)', match: (t) => t.toUpperCase().includes('DESCANSO SEMANAL REMUNERADO') }
        ];

        atalhosDesejados.forEach(atalho => {
            const opCorrespondente = todasOpcoes.find(o => {
                const parsed = parseHorarios(o.dataset.textoOriginal);
                return atalho.match(o.dataset.textoOriginal, parsed);
            });
            if (opCorrespondente && (opCorrespondente === melhorOpcao || opCorrespondente === opcaoRhescala)) return;
            if (opCorrespondente) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'sinergy-atalho-btn';
                btn.innerText = atalho.label;
                btn.style.setProperty('color', '#0f766e', 'important');
                btn.style.setProperty('background', '#ffffff', 'important');
                btn.style.setProperty('border-color', '#1ab394', 'important');
                btn.onclick = () => {
                    selectHorario.value = opCorrespondente.value;
                    selectHorario.dispatchEvent(new Event('change', { bubbles: true }));
                };
                painelBotoes.appendChild(btn);
            }
        });

        selectHorario.parentElement.insertBefore(painelBotoes, selectHorario);
    }

    // =========================================================================
    // Observadores
    // =========================================================================
    let timerAnalise = null;
    function agendarAnalise() {
        clearTimeout(timerAnalise);
        timerAnalise = setTimeout(analisarTabela, 200);
    }

    let observerTabela = null;
    function observarTabela() {
        const tbody = document.querySelector('#tblEmpresaBody');
        if (!tbody || observerTabela) return;
        observerTabela = new MutationObserver(() => agendarAnalise());
        observerTabela.observe(tbody, { childList: true, subtree: true });
    }

    let observerModal = null;
    function observarModal() {
        if (observerModal || !document.body) return;
        let timerModal = null;
        observerModal = new MutationObserver((mutations) => {
            if (analisandoTabela) return;
            // Ignora mutações geradas na tabela ou no nosso próprio painel de resumo/atalhos
            const relevante = mutations.some(m => {
                const alvo = m.target && m.target.nodeType === 1 ? m.target : (m.target && m.target.parentElement);
                if (!alvo) return false;
                if (alvo.closest && (alvo.closest('#tblEmpresaBody') || alvo.closest('#sinergy-resumo') || alvo.closest('.painel-atalhos-sinergy'))) {
                    return false;
                }
                return true;
            });
            if (!relevante) return;
            clearTimeout(timerModal);
            timerModal = setTimeout(() => otimizarModalTrocaHorario(false), 180);
        });
        observerModal.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
    }

    injetarEstilos();
    analisarTabela();
    observarTabela();
    observarModal();

    window.addEventListener('load', () => setTimeout(analisarTabela, 800));

    document.addEventListener('click', (e) => {
        const linkModal = e.target.closest('a[onclick*="AbrirTrocaHorarioModal"], i.fa-clock-o');
        if (linkModal) {
            const sel = encontrarSelectModal();
            if (sel) sel.dataset.otimizadoParaData = '';
            setTimeout(() => otimizarModalTrocaHorario(true), 400);
        }
    });

})();

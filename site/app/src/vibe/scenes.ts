import { esc } from '../../../../packages/render/src/svg.ts';
import type { Lang, Replay } from '../../../../packages/render/src/vibe/archive.ts';
import { entryName, toolName } from '../../../../packages/render/src/vibe/archive.ts';
import { logoSvg, material, splitModel, toolLogo } from '../../../../packages/render/src/vibe/models.ts';
import { candyWord, posterIds, posterName, posterSvg } from '../../../../packages/render/src/vibe/posters.ts';
import { autopilot, burn, dollarsText, headline, highlights, niceDate, number, personas, pick, pricing, shortNumber, span, time, type Toy, type ToyArt } from '../../../../packages/render/src/vibe/story.ts';

export const sceneNames = (lang: Lang) => lang === 'zh'
  ? ['开场', '模型出场', '主力工具', 'Token 账单', '连续提交', '最晚收工', '写法画像', '高光贴纸']
  : ['Opening', 'Models', 'Main tool', 'Tokens', 'Streak', 'Late hours', 'Persona', 'Stickers'];
export interface View { scene: number; lang: Lang; trait: number; poster: number; deck: boolean }
export const initial = (lang: Lang): View => ({ scene: 0, lang, trait: 0, poster: 0, deck: false });
export function renderScene(r: Replay, v: View, art: ToyArt) {
  const { lang, scene } = v, t = pick(lang); let sequence = 0;
  const candy = (s: string, color = 'pink', size = '', action = '') => {
    const i = sequence++, tag = action ? 'button' : 'span';
    return `<${tag} class="candy ${size}" ${action ? `data-act="${action}" aria-haspopup="dialog"` : ''} style="--i:${i};--tilt:${i % 2 ? 1.6 : -2.5}deg">${candyWord(s, color, 'word-'+i)}</${tag}>`;
  };
  const toy = (id: Toy, cls = '') => `<img class="toy ${cls}" src="${art[id]}" alt="" draggable="false">`;
  const mark = (s: string) => `<mark>${esc(s)}</mark>`;
  const line = (s: string, cls = '') => `<div class="line ${cls}">${s}</div>`;
  const aux = (s: string) => `<p class="note">${s}</p>`;
  const hint = (action: string, label: string) => `<button class="detail-link" data-act="${action}" aria-haspopup="dialog">${esc(label)} <span aria-hidden="true">↗</span></button>`;
  const name = r.name || t('未命名项目','Untitled project');
  const stage = (html: string, cls = '') => `<section class="scene ${cls}" data-scene="${scene + 1}" tabindex="-1" aria-label="${sceneNames(lang)[scene]}" style="--mark-delay:${Math.max(0,sequence-1)*105+930}ms">${html}</section>`;
  if (scene === 0) {
    const meta = [r.commits !== null ? t(`${number(r.commits)} 次提交`,`${number(r.commits)} commits`) : '', r.activeDays !== null ? t(`${number(r.activeDays)} 天有提交`,`${number(r.activeDays)} active days`) : ''].filter(Boolean).join('  /  ');
    return stage(`<div class="cover-composition">${toy('pencils','satellite left')}${toy('laptop','satellite right')}`
      + line(t('翻翻看','See how'), 'cover-intro') + line(candy(name,'pink','project-word'),'project-line')
      + line(t('是怎么写出来的','came together'), 'cover-ending') + '</div>'
      + `<div class="cover-meta">${span(r) ? `<span>${esc(span(r))}</span>` : ''}${meta ? `<span class="meta-pill">${esc(meta)}</span>` : ''}</div>`
      + `<button class="start" data-act="next">${t('开始看','Start')} <span aria-hidden="true">→</span></button>`, 'cover');
  }
  if (scene === 1) {
    if (!r.roll.groups.length) return stage(line(t('还没有模型记录','No models recorded yet')) + aux(t('这份档案里没有归到具体模型的代码或会话。','No code or sessions were attributed to a named model.')) + toy('visor'));
    const periodName = (date: string) => !date ? t('未记日期','Undated') : r.roll.weekly ? t(`${niceDate(date,lang)} 当周`,`Week of ${niceDate(date,lang)}`) : new Intl.DateTimeFormat(lang==='zh'?'zh-CN':'en-US',{year:'numeric',month:'long',timeZone:'UTC'}).format(new Date(date+'-01T00:00:00Z'));
    const groups = r.roll.groups.map((p, pi) => `<div class="period" id="period-${pi}"><h3>${esc(periodName(p.date))}</h3>${p.rows.map((row,j) => {
      const e = r.roll.entries[row.index], m = splitModel(e.model || toolName(e.tool),e.family), mat = material(m.brand);
      const icon = e.model ? logoSvg(mat.logo) : toolLogo(e.tool);
      return `<div class="roll-row" style="--drift:${[-1.25,-.36,.55,1.13,.1][j%5]}em;--i:${Math.min(j,6)}"><button class="capsule" style="--hue:${mat.color};--shine:${mat.light};--shade:${mat.shade};--tilt:${[-2.5,-1.6,1.2,-2,1.7][j%5]}deg" data-act="model" data-p="${pi}" data-j="${j}" aria-haspopup="dialog">${icon}<span class="wordmark"><b>${esc(m.family)}</b>${m.series ? `<b>${esc(m.series)}</b>` : ''}</span>${m.variant ? `<small>${esc(m.variant)}</small>` : ''}</button></div>`;
    }).join('')}</div>`).join('');
    return stage(`<h1 class="roll-heading" tabindex="-1">${t('按时间看，谁先后上过场','Models, in order of appearance')}</h1><div class="reel" tabindex="0" aria-label="${t('按时间浏览模型','Browse models chronologically')}">${groups}</div><div class="roll-controls"><button data-act="roll-up" aria-label="${t('向上翻','Scroll up')}">↑</button><span>${t('点名字看具体行数','Tap a model for its numbers')}</span><button data-act="roll-down" aria-label="${t('向下翻','Scroll down')}">↓</button></div>`, 'casting');
  }
  if (scene === 2) {
    const lead = r.agents[0];
    if (!lead) return stage(line(t('还没有工具归因记录','No tool breakdown yet'))+line(mark(t('这份档案还没有识别出 AI 工具。','No lines were attributed to an AI tool.')))+toy('gamepad')+hint('tools',t('查看代码占比','See code breakdown')));
    const roast = lead.pct >= 75 ? t('理直气壮摸五分钟鱼。','five guilt-free minutes on your phone.') : lead.pct >= 40 ? t('刚好起身倒杯水。','just enough time to grab a drink.') : t('几家轮着上，谁也没闲着。','with the rest of the lineup right behind.');
    const setup = lead.pct >= 40 ? t('趁它挂着 Thinking，你刚好','Every Thinking spinner meant') : t('这次不止一家出力，','Shared across tools,');
    return stage(line(candy(lead.name,'orange','tool-word'))+line(t('写了 ','wrote ')+candy(lead.pct.toFixed(1)+'%','pink','stat','tools')+t(' 的新增代码。',' of the new lines.'))
      +line(setup,'aside')+line(mark(roast),'punch')+toy('gamepad')+hint('tools',t('查看代码明细','See full breakdown')), 'partner');
  }
  if (scene === 3) {
    const b = burn(r);
    if (b.dollars === null) return stage(line(t('没有 Token 记录','No token total'))+line(mark(t('这份档案没有记录 Token 用量。','Token usage wasn’t recorded in this archive.')))+toy('laptop'));
    const roast = b.coffees ? t(`四舍五入够买 ${number(b.coffees)} 杯冰美式。`,`Roughly ${number(b.coffees)} iced americanos.`) : t('还不到一杯冰美式的钱。','Still less than one iced americano.');
    const aside = b.mode === 'recorded'
      ? t('按归档记录费用，大约是','from recorded archive pricing, around')
      : b.mode === 'lines'
        ? t('按行数粗算，差不多是','roughly estimated from lines at')
        : b.mode === 'weighted'
          ? t('按各模型公开输入单价，差不多是','at model list input rates, around')
          : b.mode === 'mixed'
            ? t('按模型公开输入单价，差不多是','at model input rates, around')
            : t(`按 $${pricing.fallbackUsdPerMillion}/M 输入下限算，差不多是`,`at the $${pricing.fallbackUsdPerMillion}/M input floor, around`);
    const basis = b.mode === 'recorded'
      ? (r.costSource === 'catalog'
        ? t('按归档离线模型价目表计算','Calculated from offline model pricing catalog')
        : t('按归档记录费用汇总','From recorded archive cost estimate'))
      : b.mode === 'lines'
        ? t(`按每行 ${pricing.tokensPerLine} Token 与 $${pricing.fallbackUsdPerMillion}/M 下限粗算`,`Estimated at ${pricing.tokensPerLine} tok/line & $${pricing.fallbackUsdPerMillion}/M floor`)
        : b.mode === 'weighted'
          ? t('按各模型公开输入价加权估算','Model-weighted list input rates')
          : b.mode === 'mixed'
            ? t(`按模型输入价加权，其余按 $${pricing.fallbackUsdPerMillion}/M 下限估算`,`Model-weighted input rates; rest at $${pricing.fallbackUsdPerMillion}/M floor`)
            : t(`未匹配到价目表，按 ${pricing.fallbackModel} $${pricing.fallbackUsdPerMillion}/M 下限估算`,`Unmatched models at $${pricing.fallbackUsdPerMillion}/M ${pricing.fallbackModel} floor`);
    return stage(line(t('一共跑了 ','Total volume: ')+candy(shortNumber(b.estimatedTokens?r.lines:r.tokens,lang),'orange','inline-stat')+t(b.estimatedTokens?' 行代码，':' Token，',b.estimatedTokens?' lines,':' tokens,'))
      +line(aside,'aside')
      +line(candy(dollarsText(b.dollars),'pink','large-stat','price'))+line(mark(roast),'punch')+toy('laptop')
      +`<p class="note price-basis">${esc(basis)}</p>`+hint('price',t('查看折算方式','How this is estimated')),'burn');
  }
  if (scene === 4) {
    const quiet = r.quiet;
    if (!r.streak.length) return stage(line(t('没有按天记录','No daily timeline'))+line(mark(t('这份档案没有按天统计提交。','Daily commit dates weren’t recorded here.')))+toy('trophy'));
    const dates = quiet && !r.streak.some(d=>d.date===quiet.date) ? [...r.streak, quiet] : r.streak;
    return stage(line(t('最长连续','Longest streak:'))+line(candy(String(r.streak.length),'orange','large-stat')+t(' 天有提交。',r.streak.length===1?' active day.':' days in a row.'))
      + (quiet ? line(t(`改动最少的是${niceDate(quiet.date,lang,true)}，`,`Quietest day was ${niceDate(quiet.date,lang,true)} —`),'aside') + line(mark((quiet.lines===0 ? t('一行没加，但也提交了一次。','zero new lines, still checked in.') : t(`只写了 ${number(quiet.lines)} 行，也算没断更。`,`only ${number(quiet.lines)} new ${quiet.lines===1?'line':'lines'}, streak intact.`))),'punch') : '')
      + toy('trophy','small-toy') + `<div class="day-strip">${dates.map(d=>`<button class="${d.date===quiet?.date?'on':''}" data-act="day" data-date="${d.date}" aria-pressed="${d.date===quiet?.date}">${d.date.slice(5).replace('-','/')}</button>`).join('')}</div><output class="day-detail" aria-live="polite">${quiet ? `${quiet.date}　+${number(quiet.lines)}` : t('点日期看当天行数','Tap a date for its added lines')}</output>`, 'streak');
  }
  if (scene === 5) {
    if (r.peak === null) return stage(line(t('没有时段记录','No hourly breakdown'))+line(mark(t('这份档案没有按小时统计提交。','Hourly commit counts weren’t recorded here.')))+toy('lamp'));
    const h = r.peak, night = h < 6, late = h >= 21;
    const partner = r.roll.partners[h];
    const hourBtn = (n: number, i: number) => `<button data-act="hour" data-hour="${i}" aria-pressed="${i===h}" aria-label="${time(i*60)} · ${n}" class="${i===h?'on':''}"><i style="--height:${4+30*n/r.hours[h]}px"></i></button>`;
    const hourLabels = (start: number) => `<div class="clock-labels" aria-hidden="true">${Array.from({length:12},(_,k)=>`<span>${String(start+k).padStart(2,'0')}</span>`).join('')}</div>`;
    return stage(line(t(night?'凌晨':late?'夜里':'白天',night?'At':late?'Late at':''))
      +line(candy(time(h*60),'violet','large-stat'))+line(t('提交最密，一共交了 ','was your busiest hour, with ')+candy(number(r.hours[h]),'pink','inline-stat')+t(' 次。',' commits.'))
      +line(mark(t(night?'外头都睡了，你还在催 AI 改代码。':late?'白天聊完，晚上才开始真写。':'作息很稳，到点就交活。',night?'Everyone else was asleep; you were still prompting.':late?'Quiet nights got the most code done.':'Steady daytime hours.')),'punch')
      +toy('lamp','small-toy')+`<div class="clock-strip" aria-label="${t('24 小时提交分布','Commits across 24 hours')}">${r.hours.slice(0,12).map((n,i)=>hourBtn(n,i)).join('')}${hourLabels(0)}${r.hours.slice(12).map((n,i)=>hourBtn(n,i+12)).join('')}${hourLabels(12)}</div><output class="hour-detail" aria-live="polite">${partner ? esc(t(`${entryName(r.roll.entries[partner.index])} 在这个钟点开了 ${partner.starts} 次会话。`,`${entryName(r.roll.entries[partner.index])} started ${partner.starts} sessions during this hour.`)) : `${time(h*60)}–${time(h*60+59)}　${r.hours[h]} ${t('次提交','commits')}`}</output>`, 'midnight');
  }
  if (scene === 6) {
    const traits = personas(r,lang), h = traits[v.trait] ?? headline(r,lang), year = r.from && r.from.slice(0,4)===r.to.slice(0,4) ? r.from.slice(0,4) : '';
    return stage(line(t('这个项目的 ','Your ')+(year ? candy(year,'pink','inline-stat') : '')+t(' 写法画像',' builder persona'),'persona-intro')
      +`<h1 class="persona-name" tabindex="-1">${mark(h.title)}</h1>`+toy(h.toy,'persona-toy')+aux(esc(h.reason))
      +(traits.length>1?`<div class="traits" aria-label="${t('其他符合的特征','Other matching traits')}">${traits.map((a,i)=>`<button data-act="trait" data-i="${i}" aria-pressed="${v.trait===i}" class="${v.trait===i?'on':''}">${esc(a.short)}</button>`).join('')}</div>`:''),'persona');
  }
  if (!v.deck) return stage(line(t('关键数字','Key numbers,'))+line(mark(t('一页贴齐','on stickers')),'punch')
    +`<div class="cluster">${highlights(r,lang).map((b,i)=>`<button data-act="bubble" data-i="${i}" class="bubble b${i}" aria-pressed="false" aria-label="${esc(b.label+' · '+b.value+' · '+b.detail)}"><span class="coin"><span class="front"><small>${esc(b.label)}</small>${candyWord(b.value,b.color,'bubble-'+i)}<small>${esc(b.unit)}</small></span><span class="back">${esc(b.detail)}</span></span></button>`).join('')}</div>`
    +`<button class="start" data-act="deck">${t('导出分享海报','Share posters')} <span>→</span></button>`, 'stickers');
  return stage(`<div class="deck">${posterIds.map((id,i)=>{
    const pos = (i-v.poster+3)%3;
    const svg = posterSvg(r,lang,id,art);
    if (!pos) return `<div class="card front-card">${svg}</div>`;
    const side = pos === 1 ? 'right' : 'left', action = pos === 1 ? 'next-poster' : 'prev-poster';
    return `<button class="card ${side}-card" data-act="${action}" aria-label="${posterName(id,lang)}"><img alt="" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}"></button>`;
  }).join('')}</div><div class="deck-controls"><button data-act="prev-poster" aria-label="${t('上一张海报','Previous poster')}">←</button><strong>${posterName(posterIds[v.poster],lang)}</strong><button data-act="next-poster" aria-label="${t('下一张海报','Next poster')}">→</button></div><div class="poster-dots" aria-hidden="true">${posterIds.map((_,i)=>`<i class="${i===v.poster?'on':''}"></i>`).join('')}</div><div class="downloads"><button data-act="png">↓ PNG <small>2×</small></button><button data-act="svg">↓ SVG</button><button data-act="html">${t('保存离线 HTML','Save offline HTML')}</button></div>`, 'sharing');
}

export function details(r: Replay, lang: Lang, action: string, pi = 0, j = 0) {
  const t = pick(lang);
  if (action === 'price') {
    const b = burn(r);
    const rateText = (usd: number) => '$' + usd.toLocaleString('en-US', { maximumFractionDigits: 2 }) + '/M';
    const summary = b.mode === 'recorded'
      ? t('费用直接取自归档记录的离线价目表汇总（costUsd）。', 'Cost is taken directly from the archive’s recorded offline pricing total (costUsd).')
      : b.estimatedTokens
        ? t(`档案未记录 Token 总量，这里按每新增一行折合 ${pricing.tokensPerLine} 个 Token，并以 ${pricing.fallbackModel} 每百万 $${pricing.fallbackUsdPerMillion} 的下限费率粗算。`, `Token total wasn’t recorded; estimated here at ${pricing.tokensPerLine} tokens per added line using the ${pricing.fallbackModel} $${pricing.fallbackUsdPerMillion}/M floor.`)
        : b.mode === 'weighted'
          ? t(`按各模型已记录 Token 与参考价目表中的公开输入单价加权折算；未识别或未归属 Token 按 ${pricing.fallbackModel} 每百万 $${pricing.fallbackUsdPerMillion} 下限计。`, `Weighted by recorded per-model tokens using reference list input rates; unrecognized or unattributed tokens fall back to the ${pricing.fallbackModel} $${pricing.fallbackUsdPerMillion}/M floor.`)
          : b.mode === 'mixed'
            ? t(`已识别模型按参考价目表中的公开输入单价折算，其余未识别或未归属 Token 按 ${pricing.fallbackModel} 每百万 $${pricing.fallbackUsdPerMillion} 下限计。`, `Recognized models use reference list input rates; remaining unrecognized or unattributed tokens use the ${pricing.fallbackModel} $${pricing.fallbackUsdPerMillion}/M floor.`)
            : t(`归档未匹配到价目表中的模型，按 ${pricing.fallbackModel} 的公开输入价每百万 $${pricing.fallbackUsdPerMillion} 下限折算。`, `No archive models matched the reference rate table; estimated at ${pricing.fallbackModel}’s listed input floor of $${pricing.fallbackUsdPerMillion} per million tokens.`);
    const breakdown = b.rows.length
      ? `<h3>${t('按模型明细','Per-model rates')}</h3><dl class="price-table">${b.rows.map(row =>
        `<dt>${esc(row.model || t('未归属 / 其他','Unattributed / other'))}<small>${(row.share * 100).toFixed(1)}% · ${esc(rateText(row.usdPerMillion))}${row.fallback ? ` (${t('下限','floor')})` : ''}</small></dt><dd>${esc(dollarsText(row.dollars))}</dd>`
      ).join('')}</dl>`
      : '';
    const caveat = b.mode === 'recorded'
      ? ''
      : `<p>${esc(t(`参考价目表日期：${pricing.effectiveDate}。归档未拆分输入、输出与缓存 Token，实际费用会随输出占比和缓存命中变化。`, `Reference rate table as of ${pricing.effectiveDate}. Archives do not split input, output, and cached tokens; actual billing varies by output mix and cache hits.`))}</p>`;
    return `<h2>${t('折算说明','Behind the estimate')}</h2><p>${esc(summary)}</p>${breakdown}${caveat}<p>${esc(t(`冰美式按每杯 ${pricing.usdPerCoffee} 美元取整。`, `Iced americanos are rounded at $${pricing.usdPerCoffee} per cup.`))}</p><a href="${pricing.source}" target="_blank" rel="noopener noreferrer">${t('查看参考单价','Reference pricing')} ↗</a>`;
  }
  if (action === 'model') {
    const row = r.roll.groups[pi].rows[j], entry = r.roll.entries[row.index];
    const value = (n: number|null) => n === null ? t('未记录','Unrecorded') : number(n);
    return `<h2>${esc(entryName(entry))}</h2><p>${esc(toolName(entry.tool))}</p><dl><dt>${t('整份档案 · 新增行','Archive · added lines')}</dt><dd>${value(entry.lines)}</dd><dt>${t('整份档案 · 工作会话','Archive · sessions')}</dt><dd>${value(entry.sessions)}</dd><dt>${t('该时段 · 新增行','Period · added lines')}</dt><dd>${value(row.lines)}</dd><dt>${t('该时段 · 开启会话','Period · sessions started')}</dt><dd>${value(row.sessions)}</dd></dl>`;
  }
  const peopleList = [...r.directors, ...r.humans].map(esc).join('、');
  const peopleBlock = peopleList || r.humanLines
    ? `<h3>${t('贡献者','Contributors')}</h3>${peopleList ? `<p>${peopleList}</p>` : ''}${r.humanLines ? `<p>${t(`另记非 AI 代码 ${number(r.humanLines)} 行。`,`${number(r.humanLines)} lines are recorded outside AI tools.`)}</p>` : ''}`
    : '';
  return `<h2>${t('代码占比明细','Code breakdown')}</h2><p>${t('百分比的分母是全部新增代码行。','Shares are measured against all added lines.')}</p><div class="agent-bars">${r.agents.map(a=>`<div><span>${esc(a.name)}</span><b>${a.pct.toFixed(1)}%　+${number(a.lines)}</b><i style="--pct:${Math.min(a.pct,100)}%"></i></div>`).join('')}</div>${peopleBlock}${r.botLines?`<p>${t('自动化任务','Automation')}　${number(r.botLines)}</p>`:''}${r.unknownLines?`<p>${t('未确认','Unattributed')}　${number(r.unknownLines)}</p>`:''}<p>${t('AI 参与度','AI share tier')}　${autopilot(r)}</p>`;
}

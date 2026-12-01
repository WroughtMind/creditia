import { esc } from '../../../../packages/render/src/svg.ts';
import type { Lang, Replay } from '../../../../packages/render/src/vibe/archive.ts';
import { entryName, toolName } from '../../../../packages/render/src/vibe/archive.ts';
import { logoSvg, material, splitModel, toolLogo } from '../../../../packages/render/src/vibe/models.ts';
import { candyWord, posterIds, posterName, posterSvg } from '../../../../packages/render/src/vibe/posters.ts';
import { autopilot, burn, dollarsText, headline, highlights, niceDate, number, personas, pick, pricing, shortNumber, span, time, type Toy, type ToyArt } from '../../../../packages/render/src/vibe/story.ts';

export const sceneNames = (lang: Lang) => lang === 'zh'
  ? ['开场', '模型登场', '本命搭档', 'Token 火力', '最长连更', '下班时间', 'Builder 人格', '高光贴纸']
  : ['Opening', 'Model roll', 'Lead partner', 'Token burn', 'The streak', 'After hours', 'Builder persona', 'Highlights'];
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
  const stage = (html: string, cls = '') => `<section class="scene ${cls}" data-scene="${scene + 1}" aria-label="${sceneNames(lang)[scene]}" style="--mark-delay:${Math.max(0,sequence-1)*105+930}ms">${html}</section>`;
  if (scene === 0) {
    const meta = [r.commits !== null ? t(`${number(r.commits)} 次提交`,`${number(r.commits)} commits`) : '', r.activeDays !== null ? t(`${number(r.activeDays)} 天开工`,`${number(r.activeDays)} active days`) : ''].filter(Boolean).join('  /  ');
    return stage(`<div class="cover-composition">${toy('pencils','satellite left')}${toy('laptop','satellite right')}`
      + line(t('开始翻看','Open the replay for'), 'cover-intro') + line(candy(name,'pink','project-word'),'project-line')
      + line(t('的 Vibe 编码档案','and its Vibe coding story'), 'cover-ending') + '</div>'
      + `<div class="cover-meta">${span(r) ? `<span>${esc(span(r))}</span>` : ''}${meta ? `<span class="meta-pill">${esc(meta)}</span>` : ''}</div>`
      + `<button class="start" data-act="next">${t('开始放映','Start replay')} <span aria-hidden="true">→</span></button>`, 'cover');
  }
  if (scene === 1) {
    if (!r.roll.groups.length) return stage(line(t('演员表还空着','An open casting call')) + aux(t('这份档案还没记下创作模型。','No authoring models were recorded.')) + toy('visor'));
    const periodName = (date: string) => !date ? t('日期未记','Undated') : r.roll.weekly ? t(`${niceDate(date,lang)} 当周`,`Week of ${niceDate(date,lang)}`) : new Intl.DateTimeFormat(lang==='zh'?'zh-CN':'en-US',{year:'numeric',month:'long',timeZone:'UTC'}).format(new Date(date+'-01T00:00:00Z'));
    const groups = r.roll.groups.map((p, pi) => `<div class="period" id="period-${pi}"><h3>${esc(periodName(p.date))}</h3>${p.rows.map((row,j) => {
      const e = r.roll.entries[row.index], m = splitModel(e.model || toolName(e.tool),e.family), mat = material(m.brand);
      const icon = e.model ? logoSvg(mat.logo) : toolLogo(e.tool);
      return `<div class="roll-row" style="--drift:${[-1.25,-.36,.55,1.13,.1][j%5]}em;--i:${Math.min(j,6)}"><button class="capsule" style="--hue:${mat.color};--shine:${mat.light};--shade:${mat.shade};--tilt:${[-2.5,-1.6,1.2,-2,1.7][j%5]}deg" data-act="model" data-p="${pi}" data-j="${j}" aria-haspopup="dialog">${icon}<span class="wordmark"><b>${esc(m.family)}</b>${m.series ? `<b>${esc(m.series)}</b>` : ''}</span>${m.variant ? `<small>${esc(m.variant)}</small>` : ''}</button></div>`;
    }).join('')}</div>`).join('');
    return stage(`<h1 class="roll-heading">${t('这一程，谁来写？','Who showed up to write?')}</h1><div class="reel" tabindex="0" aria-label="${t('按时间浏览阵容','Browse the chronological roll')}">${groups}</div><div class="roll-controls"><button data-act="roll-up" aria-label="${t('向上翻','Scroll up')}">↑</button><span>${t('点名字，看它写了多少','Tap a name for its credits')}</span><button data-act="roll-down" aria-label="${t('向下翻','Scroll down')}">↓</button></div>`, 'casting');
  }
  if (scene === 2) {
    const lead = r.agents[0];
    if (!lead) return stage(line(t('这次的主笔','The lead writer'))+line(mark(t('还没留下工具署名。','has yet to leave a tool credit.')))+toy('gamepad')+hint('tools',t('查看项目署名','See project credits')));
    const roast = lead.pct >= 75 ? t('手柄都快被你盘包浆了。','That gamepad knows your fingerprints.') : lead.pct >= 40 ? t('刚好够你摸五分钟手柄。','Time for one quick game.') : t('手柄还没热，就轮到下一位。','Pass the pad to the next writer.');
    return stage(line(t('这一程，','On this run,'))+line(candy(lead.name,'orange','tool-word'))+line(t('扛下了 ','wrote ')+candy(lead.pct.toFixed(1)+'%','pink','stat','tools')+t(' 的新增行。',' of the additions.'))
      +line(t('它在 Thinking，','While it was thinking…'),'aside')+line(mark(roast),'punch')+toy('gamepad')+hint('tools',t('查看完整署名','See the full credits')), 'partner');
  }
  if (scene === 3) {
    const b = burn(r);
    if (b.dollars === null) return stage(line(t('这台终端','This terminal'))+line(mark(t('还没留下用量。','kept its meter off.')))+toy('laptop'));
    const roast = b.coffees ? t(`够点 ${number(b.coffees)} 杯冰美式。`,`That’s ${number(b.coffees)} iced coffees.`) : t('还凑不够一杯冰美式。','Still short of an iced coffee.');
    return stage(line(t('这趟跑了 ','You ran up ')+candy(shortNumber(b.estimatedTokens?r.lines:r.tokens,lang),'orange','inline-stat')+t(b.estimatedTokens?' 行，':' Token，',b.estimatedTokens?' lines,':' tokens,'))
      +line(b.estimatedTokens ? t('按行数粗估用量，折合','a line-based estimate of') : t('折成 API 输入价，约','at the reference input rate, about'),'aside')
      +line(candy(dollarsText(b.dollars),'pink','large-stat','price'))+line(mark(roast),'punch')+toy('laptop')+hint('price',t('这笔账怎么算','How the estimate works')),'burn');
  }
  if (scene === 4) {
    const quiet = r.quiet;
    if (!r.streak.length) return stage(line(t('下一次开工，','Next time you ship,'))+line(mark(t('给日历留个印子。','leave a mark on the calendar.')))+toy('trophy')+aux(t('这份档案缺少逐日活动。','There is no dated activity in this archive.')));
    const dates = quiet && !r.streak.some(d=>d.date===quiet.date) ? [...r.streak, quiet] : r.streak;
    return stage(line(t('你一口气连更了','You kept the streak alive for'))+line(candy(String(r.streak.length),'orange','large-stat')+t(' 天。',r.streak.length===1?' day.':' days.'))
      + (quiet ? line(t(`最省墨的${niceDate(quiet.date,lang,true)}，`,`Your quietest ${niceDate(quiet.date,lang,true)}?`),'aside') + line(mark((quiet.lines===0 ? t('一行没添，也来打卡。','Showed up. Added zero lines.') : t(`只添了 ${number(quiet.lines)} 行。`,`${number(quiet.lines)} new ${quiet.lines===1?'line':'lines'}.`))),'punch') : '')
      + toy('trophy','small-toy') + `<div class="day-strip">${dates.map(d=>`<button class="${d.date===quiet?.date?'on':''}" data-act="day" data-date="${d.date}" aria-pressed="${d.date===quiet?.date}">${d.date.slice(5).replace('-','/')}</button>`).join('')}</div><output class="day-detail" aria-live="polite">${quiet ? `${quiet.date}　+${number(quiet.lines)}` : t('点一天看新增行','Choose a day to see its additions')}</output>`, 'streak');
  }
  if (scene === 5) {
    if (r.peak === null) return stage(line(t('几点收工？','What time was lights out?'))+line(mark(t('时钟这次没打卡。','The clock sat this one out.')))+toy('lamp')+aux(t('档案里没有按小时记录的提交。','No hourly commit counts were recorded.')));
    const h = r.peak, night = h < 6, late = h >= 21;
    const partner = r.roll.partners[h];
    return stage(line(t(night?'凌晨':late?'夜里':'到了',night?'In the small hours,':late?'After dark,':'At the stroke of'))
      +line(candy(time(h*60),'violet','large-stat'))+line(t('这个钟点攒了 ','the archive clocked ')+candy(number(r.hours[h]),'pink','inline-stat')+t(' 次提交。',' commits.'))
      +line(mark(t(night?'连 AI 都想劝你合上电脑。':late?'今晚的关灯键又白等了。':'这个点，键盘比闹钟还准。',night?'Even the AI wants you to get some sleep.':late?'The off switch had a quiet night.':'More punctual than an alarm clock.')),'punch')
      +toy('lamp','small-toy')+`<div class="clock-strip" aria-label="${t('24 小时提交分布','Commits across 24 hours')}">${r.hours.map((n,i)=>`<button data-act="hour" data-hour="${i}" aria-pressed="${i===h}" aria-label="${time(i*60)} · ${n}" class="${i===h?'on':''}"><i style="--height:${4+30*n/r.hours[h]}px"></i></button>`).join('')}</div><div class="clock-labels"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div><output class="hour-detail" aria-live="polite">${partner ? esc(t(`${entryName(r.roll.entries[partner.index])} 在这个钟点开启了 ${partner.starts} 次会话。`,`${entryName(r.roll.entries[partner.index])} started ${partner.starts} sessions in this hour.`)) : `${time(h*60)}–${time(h*60+59)}　${r.hours[h]} ${t('次提交','commits')}`}</output>`, 'midnight');
  }
  if (scene === 6) {
    const traits = personas(r,lang), h = traits[v.trait] ?? headline(r,lang), year = r.from && r.from.slice(0,4)===r.to.slice(0,4) ? r.from.slice(0,4) : '';
    return stage(line(t('你的 ','Your ')+(year ? candy(year,'pink','inline-stat') : '')+t(' Builder 人格',' builder persona'),'persona-intro')
      +`<h1 class="persona-name">${mark(h.title)}</h1>`+toy(h.toy,'persona-toy')+aux(esc(h.reason))
      +(traits.length>1?`<div class="traits" aria-label="${t('已解锁人格','Unlocked traits')}">${traits.map((a,i)=>`<button data-act="trait" data-i="${i}" aria-pressed="${v.trait===i}" class="${v.trait===i?'on':''}">${esc(a.short)}</button>`).join('')}</div>`:''),'persona');
  }
  if (!v.deck) return stage(line(t('这一程的','Little pieces of'))+line(mark(t('高光，贴好了。','your big replay.')),'punch')
    +`<div class="cluster">${highlights(r,lang).map((b,i)=>`<button data-act="bubble" data-i="${i}" class="bubble b${i}" aria-pressed="false" aria-label="${esc(b.label+' · '+b.value+' · '+b.detail)}"><span class="coin"><span class="front"><small>${esc(b.label)}</small>${candyWord(b.value,b.color,'bubble-'+i)}<small>${esc(b.unit)}</small></span><span class="back">${esc(b.detail)}</span></span></button>`).join('')}</div>`
    +`<button class="start" data-act="deck">${t('翻看分享海报','Open the poster deck')} <span>→</span></button>`, 'stickers');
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
    return `<h2>${t('这笔账怎么算','Behind the estimate')}</h2><p>${t('统一用 Haiku 4.5 的公开输入价作比较，每百万 Token 1 美元。实际账单还取决于模型、输出和缓存。','The comparison uses Haiku 4.5’s listed input rate of $1 per million tokens. Actual billing depends on the model, output and caching.')}</p>${b.estimatedTokens?`<p>${t(`档案缺少 Token 总量，这里假设每行新增折合 ${pricing.tokensPerLine} 个 Token。`,`No token total was recorded. This illustration assumes ${pricing.tokensPerLine} tokens per added line.`)}</p>`:''}<p>${t('冰美式按每杯 4 美元折算，取最接近的整杯数。','Each iced coffee stands for $4, rounded to the nearest cup.')}</p><a href="${pricing.source}" target="_blank" rel="noopener noreferrer">${t('查看参考单价','Reference pricing')} ↗</a>`;
  }
  if (action === 'model') {
    const row = r.roll.groups[pi].rows[j], entry = r.roll.entries[row.index];
    const value = (n: number|null) => n === null ? t('未记录','Unrecorded') : number(n);
    return `<h2>${esc(entryName(entry))}</h2><p>${esc(toolName(entry.tool))}</p><dl><dt>${t('整份档案 · 新增行','Archive · added lines')}</dt><dd>${value(entry.lines)}</dd><dt>${t('整份档案 · 创作会话','Archive · authoring sessions')}</dt><dd>${value(entry.sessions)}</dd><dt>${t('本期 · 新增署名行','This period · dated additions')}</dt><dd>${value(row.lines)}</dd><dt>${t('本期 · 开始的会话','This period · session starts')}</dt><dd>${value(row.sessions)}</dd></dl>`;
  }
  return `<h2>${t('这一程的署名','The project credits')}</h2><p>${t('下列比例以全部新增行为分母。','Shares are measured against all added lines.')}</p><div class="agent-bars">${r.agents.map(a=>`<div><span>${esc(a.name)}</span><b>${a.pct.toFixed(1)}%　+${number(a.lines)}</b><i style="--pct:${Math.min(a.pct,100)}%"></i></div>`).join('')}</div><h3>${t('人类主导','Human direction')}</h3><p>${esc(r.directors.join(', ') || t('项目作者','Project author'))}${r.humans.length ? `<br>${t('贡献者','Contributors')}　${esc(r.humans.join(', '))}` : ''}</p>${r.humanLines?`<p>${t(`贡献者名下另记 ${number(r.humanLines)} 行。`,`${number(r.humanLines)} lines are separately attributed to contributors.`)}</p>`:''}${r.botLines?`<p>${t('自动化任务','Automation')}　${number(r.botLines)}</p>`:''}${r.unknownLines?`<p>${t('未确认','Unattributed')}　${number(r.unknownLines)}</p>`:''}<p>${t('自动驾驶度','Autopilot')}　${autopilot(r)}</p>`;
}

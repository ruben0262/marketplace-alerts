import { useEffect, useState } from 'react';
import { ArrowUpRight, Plus, Bot, MessageCircle, ShieldCheck } from 'lucide-react';
import { useSession } from './session';
import { api, useAction } from './api';
import { Field, Status, Submit, ConfirmDialog } from './ui';

function BotForm({ bot, busy, onSave, onCancel }) {
  const [name, setName] = useState(bot?.name || ''), [botToken, setBotToken] = useState(''), [chatId, setChatId] = useState('');
  return <form className="bot-form" onSubmit={e => {
    e.preventDefault();
    onSave({ name: name.trim(), ...(botToken.trim() && { botToken: botToken.trim() }), ...(chatId.trim() && { chatId: chatId.trim() }) });
  }}>
    <h3>{bot ? `Edit ${bot.name}` : 'Add a Telegram chat'}</h3>
    {!bot && <ol className="guide-steps">
      <li><span className="guide-icon" aria-hidden="true"><Bot size={20} /></span><div><strong>Create a bot</strong><p>Message <a href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer">@BotFather <ArrowUpRight size={13} /></a>, send <code>/newbot</code>, and copy the token it gives you.</p></div></li>
      <li><span className="guide-icon" aria-hidden="true"><MessageCircle size={20} /></span><div><strong>Start a chat with it</strong><p>Open your bot and tap Start. Get your chat ID from <a href="https://t.me/userinfobot" target="_blank" rel="noopener noreferrer">@userinfobot <ArrowUpRight size={13} /></a>. For a group, add the bot to it.</p></div></li>
    </ol>}
    <Field label="Destination name" value={name} onChange={e => setName(e.target.value)} required maxLength={60} placeholder="e.g. My phone" />
    <div className="field-row">
      <Field label="Bot token" type="password" autoComplete="new-password" value={botToken} onChange={e => setBotToken(e.target.value)} required={!bot} placeholder={bot ? 'Saved securely · enter to replace' : '123456:ABC…'} />
      <Field label="Chat ID" type="password" autoComplete="new-password" value={chatId} onChange={e => setChatId(e.target.value)} required={!bot} placeholder={bot ? 'Saved securely · enter to replace' : 'e.g. 123456789'} />
    </div>
    {bot && <p className="field-note">Leave the token and chat ID empty to keep the saved ones.</p>}
    <div className="form-actions"><button className="button secondary" type="button" disabled={busy} onClick={onCancel}>Cancel</button><Submit busy={busy}>{bot ? 'Save destination' : 'Add destination'}</Submit></div>
  </form>;
}

export default function TelegramSettings() {
  const { user, setUser, refresh } = useSession(), action = useAction();
  const bots = user.telegramBots || [];
  const [editing, setEditing] = useState(bots.length ? null : 'new'), [deleting, setDeleting] = useState(null);
  const save = (bot, values) => action.run(async notify => {
    const result = await api(bot ? `/telegram-bots/${bot.id}` : '/telegram-bots', { method: bot ? 'PATCH' : 'POST', body: values });
    setUser(result.user); setEditing(null);
    notify(bot ? 'Destination saved.' : 'Chat added. Send a test message to check it works.');
  });
  const test = bot => action.run(async notify => {
    try {
      const result = await api(`/telegram-bots/${bot.id}/test`, { method: 'POST' });
      if (result.user) setUser(result.user);
      if (!result.ok) throw new Error(result.message);
      notify(`${bot.name}: ${result.message}`);
    } finally { await refresh(); }
  });
  return <section className="panel" id="telegram">
    <p className="panel-help">Get new finds in any Telegram chat or group. Pick which chats each search uses.</p>
    {bots.length > 0 && <ul className="destination-list">{bots.map(bot => <li key={bot.id}><article className="destination" aria-label={bot.name}>
      <div className="destination-main">
        <span className="destination-avatar" aria-hidden="true">{bot.name.charAt(0).toUpperCase()}</span>
        <div className="destination-text"><h3>{bot.name}</h3><p>{bot.connection?.ok ? bot.connection.chatType === 'private' ? 'Private chat' : 'Group or channel' : bot.connection?.message && bot.connection.message !== 'Configuration updated. Test the connection.' ? bot.connection.message : 'Send a test to check it works'}</p></div>
        <Status tone={bot.connection?.ok ? 'good' : 'warn'}>{bot.connection?.ok ? 'Verified' : 'Not verified'}</Status>
      </div>
      {editing === bot.id ? <BotForm key={bot.id} bot={bot} busy={action.busy} onSave={values => save(bot, values)} onCancel={() => setEditing(null)} />
        : <div className="destination-actions"><button type="button" className="button secondary small" disabled={action.busy || editing !== null} onClick={() => test(bot)}>Send test message</button><button type="button" className="button ghost small" disabled={action.busy} onClick={() => setEditing(bot.id)}>Edit</button><button type="button" className="button ghost small danger" disabled={action.busy} onClick={() => setDeleting(bot)}>Delete</button></div>}
    </article></li>)}</ul>}
    {editing === 'new' ? <BotForm busy={action.busy} onSave={values => save(null, values)} onCancel={() => setEditing(null)} /> : <button className="button secondary add-button" type="button" disabled={action.busy || editing !== null} onClick={() => setEditing('new')}><Plus size={18} /> Add Telegram destination</button>}
    {deleting && <ConfirmDialog title={`Delete “${deleting.name}”?`} text={`It will be removed from every search that uses it. Searches keep their other alerts.${user.recoveryTelegramBotId === deleting.id ? ' Telegram account recovery will also be turned off.' : ''}`} confirm="Delete destination" cancel="Keep destination" busy={action.busy} onClose={() => setDeleting(null)} onConfirm={() => action.run(async notify => {
      const result = await api(`/telegram-bots/${deleting.id}`, { method: 'DELETE' });
      setUser(result.user); setDeleting(null); notify('Destination deleted. Your searches have been updated.');
    })} />}
  </section>;
}

// Password reset links can go to one verified private chat.
export function TelegramRecovery() {
  const { user, setUser } = useSession(), action = useAction();
  const privateBots = (user.telegramBots || []).filter(bot => bot.connection?.ok && bot.connection.chatType === 'private');
  const [recoveryId, setRecoveryId] = useState(user.recoveryTelegramBotId || '');
  useEffect(() => { setRecoveryId(user.recoveryTelegramBotId || ''); }, [user.recoveryTelegramBotId]);
  return <form className="setting-row-block" onSubmit={e => { e.preventDefault(); action.run(async notify => {
    const result = await api('/settings', { method: 'PATCH', body: { recoveryTelegramBotId: recoveryId || null } });
    setUser(result.user); notify(recoveryId ? 'Password recovery will use this private chat.' : 'Telegram recovery is off. Keep your recovery key safe.');
  }); }}>
    <div className="setting-row">
      <span className="row-icon" aria-hidden="true"><ShieldCheck size={20} /></span>
      <div className="row-text"><strong>Password recovery</strong><small>{privateBots.length ? 'Get reset links in a verified private Telegram chat, as well as with your recovery key.' : 'Use your recovery key. Add and test a private Telegram chat to receive reset links there too.'}</small></div>
    </div>
    {privateBots.length > 0 && <div className="inline-form inline-row">
      <Field label="Password recovery destination"><select value={recoveryId} onChange={e => setRecoveryId(e.target.value)}><option value="">Off, use my recovery key</option>{privateBots.map(bot => <option key={bot.id} value={bot.id}>{bot.name}</option>)}</select></Field>
      <Submit busy={action.busy} disabled={action.busy || recoveryId === (user.recoveryTelegramBotId || '')} className="secondary">Save recovery destination</Submit>
    </div>}
  </form>;
}

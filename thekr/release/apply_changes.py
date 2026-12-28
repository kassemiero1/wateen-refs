#!/usr/bin/env python3
"""Checks a file of the Sheikh's decisions and applies the approved parts to the library.

  python3 thekr/release/apply_changes.py CHANGES.json            shows what would happen, writes nothing
  python3 thekr/release/apply_changes.py CHANGES.json --write    writes library.json, approvals.json, changes/
  python3 thekr/release/apply_changes.py --compared ID "where"   after comparing the wording with its source

New or changed source wording is saved with "verified": false, and the app refuses it until --compared
says where it was compared. The repository is public: write the reviewer as a role, not a name.
"""
import copy, hashlib, json, re, sys
from pathlib import Path

CONTENT = Path(__file__).resolve().parent.parent / 'content'

FIELDS = {'text_ar', 'title_ar', 'question_ar', 'narrator_ar', 'ref_ar', 'grade_ar', 'explanation_ar',
          'explanation_ref_ar', 'note_ar', 'category', 'hijri_months', 'occasion'}
SOURCE_TEXT = {'text_ar', 'narrator_ar', 'ref_ar', 'grade_ar', 'explanation_ar', 'explanation_ref_ar'}
KINDS = {'quran', 'hadith', 'athar', 'scholar'}
CATEGORIES = {'hadith', 'quran', 'adhkar', 'prayer', 'adab', 'sunnah', 'month', 'days', 'tawhid', 'salaf', 'fatawa',
              'late_night', 'origins', 'mistakes', 'masjid', 'virtues', 'names', 'prophets', 'shamail', 'sahaba',
              'kids', 'nawawi40', 'qa', 'series'}
OCCASIONS = {'morning', 'evening', 'after_maghrib', 'night', 'last_third', 'suhoor', 'itikaf', 'friday', 'after_fard',
             'after_fajr', 'after_dhuhr', 'after_asr', 'adhan', 'before_iqama'}


def explanation_ref(item):
    e = item.get('explanation_source')
    return e.get('ref_ar') if isinstance(e, dict) else e


def fingerprint(item):
    """The recipe in 05-content-governance.md, also used in the review files."""
    parts = [item['text_ar'], item.get('title_ar'), item.get('question_ar'), item.get('narrator_ar'),
             item['source']['ref_ar'], item.get('grade_ar'), item.get('explanation_ar'), explanation_ref(item)]
    return 'F-' + hashlib.sha256('\n'.join(str(p or '') for p in parts).encode()).hexdigest()[:10]


def problem(item):
    """Why this text cannot go in the library, or None."""
    for key in ('text_ar', 'title_ar', 'question_ar', 'narrator_ar', 'grade_ar', 'explanation_ar', 'note_ar'):
        if item.get(key) is not None and not isinstance(item[key], str):
            return f'{key} is not text'
    if not (item.get('text_ar') or '').strip():
        return 'no text'
    if len(item['text_ar']) > 2000:
        return 'text longer than 2000 characters'
    if not isinstance(item['source'].get('ref_ar'), str) or not item['source']['ref_ar'].strip():
        return 'no source'
    if '<' in item['text_ar'] + item['source']['ref_ar']:
        return 'contains a placeholder or markup'
    if item['category'] not in CATEGORIES:
        return f"unknown category {item['category']}"
    months, times = item.get('hijri_months'), item.get('occasion')
    if not isinstance(months, list) or not all(type(m) is int and 1 <= m <= 12 for m in months):
        return 'bad hijri_months'
    if not isinstance(times, list) or not all(t in OCCASIONS for t in times):
        return 'bad occasion'
    if item['kind'] == 'hadith' and not (item.get('grade_ar') or '').strip():
        return 'hadith without a grading'
    if (item.get('explanation_ar') or '').strip() and not (explanation_ref(item) or '').strip():
        return 'explanation without its source'
    return None


def edited(item, changes):
    new = copy.deepcopy(item)
    for key, value in changes.items():
        if key == 'ref_ar':
            new['source']['ref_ar'] = value
        elif key == 'explanation_ref_ar':
            new['explanation_source'] = value
            new.pop('explanation_url', None)
        else:
            new[key] = value
    return new


def apply(changes, library, approvals):
    library, approvals = copy.deepcopy(library), copy.deepcopy(approvals)
    items = {i['id']: i for i in library['items']}
    done, refused, requests, to_check = [], [], [], []
    who, day, file_id = changes['reviewer'].strip(), changes['date'], changes['file_id']
    ids = [c.get('id') for c in changes['changes'] if c.get('id')]

    def approve(item, note=''):
        approvals[item['id']] = {'fingerprint': fingerprint(item), 'reviewer': who, 'date': day, 'file': file_id, 'note': note}

    for number, change in enumerate(changes['changes'], 1):
        kind = change.get('type')
        label = f"{number}. {kind} {change.get('id') or change.get('title') or (change.get('item') or {}).get('title_ar') or ''}".strip()
        refuse = lambda why: refused.append(f'{label}: {why}')
        if kind in ('feature', 'bug'):
            requests.append(f"{label}: {change.get('details', '')}")
            continue
        if kind == 'add':
            given = change.get('item') or {}
            if change.get('approved') is not True:
                requests.append(f'{label}: suggested text, not approved')
                continue
            if given.get('kind') not in KINDS:
                refuse(f"unknown kind {given.get('kind')}")
                continue
            if not change.get('source_checked'):
                refuse('source_checked is missing')
                continue
            book = given.get('book') or 'other'
            base = f"s-{book}-{re.sub(r'[^0-9a-z]+', '-', str(given.get('number') or 'x').lower()).strip('-') or 'x'}"[:50]
            new_id, n = base, 2
            while new_id in items:
                new_id, n = f'{base}-{n}', n + 1
            item = {'id': new_id, 'kind': given['kind'], 'category': given.get('category'),
                    'hijri_months': given.get('hijri_months') or [], 'occasion': given.get('occasion') or [],
                    'title_ar': given.get('title_ar') or None, 'text_ar': given.get('text_ar'),
                    'narrator_ar': given.get('narrator_ar') or None, 'repeat': None,
                    'source': {'book': book, 'number': str(given.get('number') or ''), 'ref_ar': given.get('ref_ar')},
                    'grade_ar': given.get('grade_ar') or None, 'note_ar': None, 'explanation_ar': None,
                    'explanation_source': None, 'verified': False, 'enabled_default': True}
            why = problem(item)
            same = why is None and next((i['id'] for i in items.values() if i['text_ar'].strip() == item['text_ar'].strip()), None)
            if why or same:
                refuse(why or f'the same text already exists as {same}')
                continue
            library['items'].append(item)
            items[new_id] = item
            approve(item, change.get('reason', ''))
            to_check.append(f"{new_id}: {change['source_checked']}")
            done.append(f'{label}: added as {new_id}')
            continue
        item = items.get(change.get('id'))
        if kind not in ('approve', 'edit', 'hide', 'show', 'discuss'):
            refuse('unknown type')
        elif item is None:
            refuse('no such text')
        elif ids.count(change['id']) > 1:
            refuse('this text appears more than once in the file, so the decision is unclear')
        elif change.get('fingerprint') != fingerprint(item):
            refuse(f'the wording reviewed is not the current wording (current {fingerprint(item)}); show the Sheikh the current wording')
        elif kind == 'discuss':
            approvals.pop(item['id'], None)
            requests.append(f"{label}: {change.get('note', '')}")
        elif kind == 'hide':
            item['enabled_default'] = False
            approvals.pop(item['id'], None)
            done.append(f"{label}: hidden. {change.get('reason', '')}")
        elif kind == 'approve':
            approve(item, change.get('note', ''))
            done.append(f'{label}: approved')
        elif change.get('approved') is not True:
            requests.append(f"{label}: suggested, not approved. {json.dumps(change.get('set', {}), ensure_ascii=False)}")
        elif kind == 'show':
            item['enabled_default'] = True
            approve(item, change.get('reason', ''))
            done.append(f'{label}: approved and shown')
        else:
            wanted = change.get('set')
            if not isinstance(wanted, dict) or not wanted or set(wanted) - FIELDS:
                refuse('"set" is empty or has unknown fields')
                continue
            new = edited(item, wanted)
            why = problem(new)
            source_changed = any(new.get(k) != item.get(k) for k in SOURCE_TEXT - {'ref_ar', 'explanation_ref_ar'}) \
                or new['source']['ref_ar'] != item['source']['ref_ar'] or explanation_ref(new) != explanation_ref(item)
            if why:
                refuse(why)
                continue
            if new.get('explanation_ar') and new['explanation_ar'] != item.get('explanation_ar') and 'موسوعة الأحاديث' in (explanation_ref(new) or ''):
                refuse('HadeethEnc explanations may not be edited; remove it or name another source')
                continue
            if source_changed and not change.get('source_checked'):
                refuse('source wording changed but source_checked is missing')
                continue
            if source_changed:
                new['verified'] = False
                to_check.append(f"{item['id']}: {change['source_checked']}")
            old = {k: (item['source']['ref_ar'] if k == 'ref_ar' else explanation_ref(item) if k == 'explanation_ref_ar' else item.get(k)) for k in wanted}
            library['items'][library['items'].index(item)] = new
            items[item['id']] = new
            approve(new, change.get('reason', ''))
            done.append(f"{label}: changed.\n   - before: {json.dumps(old, ensure_ascii=False)}\n   - after: {json.dumps(wanted, ensure_ascii=False)}")
    return library, approvals, done, refused, requests, to_check


def save(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1) + '\n', 'utf-8')


def compared(library, approvals, item_id, where):
    item = next((i for i in library['items'] if i['id'] == item_id), None)
    if item is None or not where.strip():
        sys.exit('Give the id of a text in the library and where its wording was compared.')
    if approvals.get(item_id, {}).get('fingerprint') != fingerprint(item):
        sys.exit(f'{item_id} has no approval of its current wording.')
    item['verified'] = True
    approvals[item_id]['compared_with'] = where.strip()
    save(CONTENT / 'library.json', library)
    save(CONTENT / 'approvals.json', approvals)
    print(f'{item_id}: compared with {where.strip()}')


def main():
    args = sys.argv[1:]
    library, approvals = (json.loads((CONTENT / f).read_text('utf-8')) for f in ('library.json', 'approvals.json'))
    if len(args) == 3 and args[0] == '--compared':
        return compared(library, approvals, args[1], args[2])
    write = '--write' in args
    files = [a for a in args if a != '--write']
    if len(files) != 1 or files[0].startswith('--'):
        sys.exit(__doc__)
    changes = json.loads(Path(files[0]).read_text('utf-8'))
    if changes.get('thekr_changes') != 1 or not isinstance(changes.get('changes'), list):
        sys.exit('Not a Thekr change file (thekr_changes 1).')
    if not str(changes.get('reviewer') or '').strip() or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', str(changes.get('date'))) \
            or not re.fullmatch(r'\d{4}-\d{2}-\d{2}(-\d+)?', str(changes.get('file_id'))):
        sys.exit('The file needs reviewer, date (YYYY-MM-DD) and file_id (the date, then -2, -3 for more files that day).')
    record = CONTENT / 'changes' / f"{changes['file_id']}.json"
    if record.exists():
        sys.exit(f'{record.name} was applied before. Give this file the next file_id.')
    library, approvals, done, refused, requests, to_check = apply(changes, library, approvals)
    if done:
        library['generated'] = changes['date']
    shown = [i for i in library['items'] if i.get('enabled_default') is not False]
    missing = [i['id'] for i in shown if approvals.get(i['id'], {}).get('fingerprint') != fingerprint(i)]
    section = lambda title, rows: f'## {title} ({len(rows)})\n\n' + ('\n'.join('- ' + r for r in rows) or '- none') + '\n\n'
    print(f"# Change file {changes['file_id']}: {'written' if write else 'only a check, nothing written'}\n\n"
          + section('Applied', done) + section('Refused: ask the Sheikh again', refused)
          + section('Compare with the source, then run --compared', to_check)
          + section('Requests and suggestions, not applied', requests)
          + f'Texts on screen without a matching approval: {len(missing)} of {len(shown)}.')
    if write:
        record.parent.mkdir(exist_ok=True)
        save(record, changes)
        save(CONTENT / 'library.json', library)
        save(CONTENT / 'approvals.json', approvals)


if __name__ == '__main__':
    main()

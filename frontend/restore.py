import json

log_file = r'C:\Users\shipr\.gemini\antigravity\brain\350f59db-008a-4c2b-9f35-5556e75210a5\.system_generated\logs\transcript_full.jsonl'
with open(log_file, 'rb') as f:
    for line in f:
        line_str = line.decode('utf-8', errors='ignore')
        if 'write_to_file' in line_str:
            try:
                data = json.loads(line_str)
                for call in data.get('tool_calls', []):
                    if call.get('name') == 'write_to_file':
                        args = call.get('args', {})
                        target = args.get('TargetFile', '')
                        content = args.get('CodeContent', '')
                        target_normalized = target.replace('\\\\', '/').replace('\\', '/')
                        
                        if 'surveillance/page.tsx' in target_normalized:
                            with open('app/surveillance/page.tsx', 'w', encoding='utf-8') as out: out.write(content)
                        elif 'tracking/page.tsx' in target_normalized:
                            with open('app/tracking/page.tsx', 'w', encoding='utf-8') as out: out.write(content)
                        elif 'register/page.tsx' in target_normalized:
                            with open('app/register/page.tsx', 'w', encoding='utf-8') as out: out.write(content)
                        elif 'logs/page.tsx' in target_normalized:
                            with open('app/logs/page.tsx', 'w', encoding='utf-8') as out: out.write(content)
            except Exception as e:
                pass

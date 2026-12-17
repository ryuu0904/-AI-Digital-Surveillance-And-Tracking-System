import os
for dp, dn, filenames in os.walk('app'):
    for f in filenames:
        if f.endswith('.tsx') and f != 'layout.tsx':
            filepath = os.path.join(dp, f)
            with open(filepath, 'r', encoding='utf-8', errors='ignore') as file:
                content = file.read()
            
            if '"use client"' in content and not content.startswith('"use client"'):
                content = content.replace('"use client";\n', '')
                content = '"use client";\n' + content
                
            if 'import { BACKEND_URL, WS_URL }' not in content:
                content = content.replace('"use client";\n', '"use client";\nimport { BACKEND_URL, WS_URL } from \'@/config\';\n')
                
            content = content.replace('http://localhost:8000', '')
            content = content.replace('ws://localhost:8000', '')
            content = content.replace('src={\}', 'src={${BACKEND_URL}}')
            
            with open(filepath, 'w', encoding='utf-8') as file:
                file.write(content)

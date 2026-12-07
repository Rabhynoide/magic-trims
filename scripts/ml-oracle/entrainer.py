# Même contenu que entrainer.ipynb, pour un PC Windows NVIDIA 8 Go (voir docs/ml-oracle.md).
# Lancer : python scripts/ml-oracle/entrainer.py   (depuis la racine du dépôt, après `npx tsx scripts/ml-oracle/donnees.mts`)

# # Magic Trims : affiner un petit modèle « texte Oracle → structure du moteur »
# 
# Notebook Unsloth (QLoRA 4 bits) prêt pour **Colab gratuit (GPU T4)** ou un **PC Windows NVIDIA 8 Go** (même code : `entrainer.py`).
# 1. Générer les données sur ton PC : `npx tsx scripts/ml-oracle/donnees.mts --sortie ml-data` (ajoute `--bulk auto` pour tout le bulk Scryfall).
# 2. Envoyer `ml-data/train.jsonl` et `ml-data/eval.jsonl` sur Colab (panneau de fichiers à gauche), ou les laisser dans le dossier courant.
# 3. Tout exécuter. À la fin : un fichier `.gguf` (quantification q4_k_m) à copier sur ton PC.
# 
# Le modèle n'est qu'un filet de secours : le moteur valide chaque sortie (`validateur.mts`) et garde la main sur les règles. Voir `docs/ml-oracle.md`.

# Colab : installer Unsloth (sur Windows local, voir docs/ml-oracle.md).

import json, os, random
from datasets import Dataset

DATA = "ml-data" if os.path.exists("ml-data/train.jsonl") else "."
MODELE = "unsloth/Qwen2.5-3B-Instruct"   # 3 Md de paramètres : tient en 8 Go en 4 bits. Alternative : "unsloth/Llama-3.2-3B-Instruct".
LONGUEUR = 1024                           # les sorties font ~250 caractères en moyenne, 1 800 au maximum (généreux).

# Même formulation que scripts/ml-oracle/format.mts (CONSIGNES / invite) : ne pas la changer d'un côté seulement.
CONSIGNES = {
    "sort": "Convertis ce texte Oracle de sort Magic en JSON {targets, effects, ...} lu par le moteur Magic Trims.",
    "declencheur": "Convertis cette capacité déclenchée Magic en JSON {condition, effects, ...} lu par le moteur Magic Trims.",
    "activee": "Convertis cette capacité activée Magic en JSON {cost, effects, ...} lu par le moteur Magic Trims.",
    "statique": "Convertis cette capacité statique Magic en JSON lu par le moteur Magic Trims.",
}
invite = lambda task, texte: f"{CONSIGNES[task]}\n\nTexte : {texte}"

def charge(nom):
    return [json.loads(l) for l in open(f"{DATA}/{nom}.jsonl", encoding="utf8") if l.strip()]
train, evalu = charge("train"), charge("eval")
print(len(train), "exemples d'entraînement,", len(evalu), "d'évaluation")

from unsloth import FastLanguageModel
from unsloth.chat_templates import get_chat_template

model, tokenizer = FastLanguageModel.from_pretrained(MODELE, max_seq_length=LONGUEUR, load_in_4bit=True, dtype=None)
model = FastLanguageModel.get_peft_model(
    model, r=32, lora_alpha=32, lora_dropout=0, bias="none",
    target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
    use_gradient_checkpointing="unsloth", random_state=3407,
)
tokenizer = get_chat_template(tokenizer, chat_template="qwen-2.5")   # Llama 3.x : "llama-3.1"

def conv(ex, avec_reponse=True):
    m = [{"role": "user", "content": invite(ex["task"], ex["input"])}]
    if avec_reponse: m.append({"role": "assistant", "content": ex["output"]})
    return m

ds = Dataset.from_list([{"text": tokenizer.apply_chat_template(conv(e), tokenize=False)} for e in train]).shuffle(seed=3407)
print(ds[0]["text"][:600])

from trl import SFTTrainer, SFTConfig
from unsloth.chat_templates import train_on_responses_only

trainer = SFTTrainer(
    model=model, tokenizer=tokenizer, train_dataset=ds,
    args=SFTConfig(
        dataset_text_field="text", max_seq_length=LONGUEUR, packing=False, dataset_num_proc=1,
        per_device_train_batch_size=2, gradient_accumulation_steps=8,   # lot effectif 16 ; baisser à 1 x 16 si manque de mémoire
        num_train_epochs=2, learning_rate=2e-4, warmup_ratio=0.03, lr_scheduler_type="linear",
        optim="adamw_8bit", weight_decay=0.01, logging_steps=10, seed=3407,
        output_dir="sorties-entrainement", report_to="none",
    ),
)
# Perte calculée sur la réponse seulement (le JSON), pas sur la consigne.
trainer = train_on_responses_only(trainer, instruction_part="<|im_start|>user\n", response_part="<|im_start|>assistant\n")
trainer.train()

# ## Évaluation sur les cartes mises de côté
# Les cartes de `eval.jsonl` ne sont pas dans l'entraînement. On mesure : JSON valide, et **identique à la lecture par motifs** du moteur. Le résultat est écrit dans `sorties-eval.jsonl` ; le contrôle structurel du moteur se lance ensuite sur ton PC :
# `npx tsx scripts/ml-oracle/validateur.mts ml-data/vocabulaire.json sorties-eval.jsonl`

FastLanguageModel.for_inference(model)
import torch
res = []
for e in evalu:
    ids = tokenizer.apply_chat_template(conv(e, False), add_generation_prompt=True, return_tensors="pt").to("cuda")
    with torch.no_grad():
        sortie = model.generate(input_ids=ids, max_new_tokens=700, do_sample=False, use_cache=True)
    texte = tokenizer.decode(sortie[0][ids.shape[1]:], skip_special_tokens=True).strip()
    res.append({"task": e["task"], "input": e["input"], "output": texte, "attendu": e["output"]})
def json_ok(s):
    try: return json.loads(s)
    except Exception: return None
valides = sum(json_ok(r["output"]) is not None for r in res)
exacts = sum(json_ok(r["output"]) is not None and json_ok(r["output"]) == json_ok(r["attendu"]) for r in res)
print(f"JSON valide : {valides}/{len(res)} · identique au moteur : {exacts}/{len(res)} ({100*exacts/len(res):.1f} %)")
with open("sorties-eval.jsonl", "w", encoding="utf8") as f:
    for r in res: f.write(json.dumps(r, ensure_ascii=False) + "\n")

# Export GGUF (llama.cpp / Ollama) : q4_k_m ≈ 2 Go pour 3 Md de paramètres.
model.save_pretrained_gguf("magic-trims-oracle", tokenizer, quantization_method="q4_k_m")
# Colab : télécharger le fichier produit (dossier magic-trims-oracle*/ , extension .gguf).

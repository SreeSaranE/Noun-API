from openai import OpenAI

client = OpenAI(
    base_url="http://localhost:8000/v1",
    api_key="am_Bte4_QRo4F5Yzfz6okaKTF-GL-25r8Rqf468RlwX-qc",
)

content = [
    "Hii",
    "Who are you?",
    "What is your name?",
    "What do you do?",
    "How are you?",
    "What can you help me with?",
    "Are you an AI?",
    "Who created you?",
    "What model are you running?",
    "Can you write code?",
    "Can you explain complex topics simply?",
    "Can you help me troubleshoot Linux issues?",
    "Can you help me learn programming?",
    "Can you summarize articles?",
    "Can you analyze images?",
    "Can you remember previous conversations?",
    "What are your limitations?",
    "Can you search the internet?",
    "Can you generate creative ideas?",
    "Tell me something interesting."
]

for i, question in enumerate(content, start=1):
    print(f"\n{'='*50}")
    print(f"Question {i}: {question}")
    print(f"{'='*50}")

    resp = client.chat.completions.create(
        model="fast-model",
        messages=[
            {"role": "user", "content": question}
        ],
        stream=True,
    )

    for chunk in resp:
        print(chunk.choices[0].delta.content or "", end="", flush=True)

    print("\n")